package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

func loopbackURL(raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || u.User != nil || u.Fragment != "" || (u.Scheme != "http" && u.Scheme != "https") || (u.Hostname() != "localhost" && u.Hostname() != "127.0.0.1" && u.Hostname() != "::1") {
		return nil, errors.New("访问与健康检查地址必须是本机 HTTP(S) 地址")
	}
	return u, nil
}
func canonical(path string) (string, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	resolved, err := filepath.EvalSymlinks(abs)
	if err != nil {
		return "", err
	}
	if strings.HasPrefix(resolved, `\\`) {
		return "", errors.New("不支持网络目录")
	}
	return resolved, nil
}
func validateApp(app *App) error {
	if len(app.Environment) > 40 {
		return errors.New("环境变量数量超限")
	}
	for key, value := range app.Environment {
		if !regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_]{0,79}$`).MatchString(key) || len(value) > 4096 || strings.ContainsRune(value, 0) {
			return errors.New("环境变量格式无效")
		}
		switch strings.ToUpper(key) {
		case "PATH", "PATHEXT", "COMSPEC", "SYSTEMROOT", "WINDIR", "LOCALAPPDATA", "WORKSPACE_HOST_DATA":
			return errors.New("不能覆盖系统路径或本地组件变量")
		}
	}
	if !appIDPattern.MatchString(app.ID) || len(app.Name) < 1 || len(app.Name) > 200 || !app.Approved {
		return errors.New("请确认项目名称与启动授权")
	}
	if !filepath.IsAbs(app.Directory) {
		return errors.New("项目目录必须是绝对路径")
	}
	directory, err := canonical(app.Directory)
	if err != nil {
		return errors.New("项目目录不存在")
	}
	info, err := os.Stat(directory)
	if err != nil || !info.IsDir() {
		return errors.New("项目目录不存在")
	}
	app.Directory = directory
	if len(app.Arguments) > 100 {
		return errors.New("启动参数过多")
	}
	for _, arg := range app.Arguments {
		if strings.ContainsRune(arg, 0) || len(arg) > 4096 {
			return errors.New("启动参数无效")
		}
	}
	executable := app.Executable
	if !filepath.IsAbs(executable) {
		executable, err = exec.LookPath(executable)
		if err != nil {
			return errors.New("找不到启动程序，请填写完整路径")
		}
	}
	executable, err = canonical(executable)
	if err != nil {
		return errors.New("启动程序不存在")
	}
	if strings.EqualFold(filepath.Ext(executable), ".cmd") {
		// npm.cmd 是 Windows 批处理；调用其同目录官方 node + npm CLI，不经过 cmd.exe。
		if !strings.EqualFold(filepath.Base(executable), "npm.cmd") {
			return errors.New("批处理仅支持 npm.cmd；其他项目请使用可执行程序")
		}
		node := filepath.Join(filepath.Dir(executable), "node.exe")
		cli := filepath.Join(filepath.Dir(executable), "node_modules", "npm", "bin", "npm-cli.js")
		if _, err = os.Stat(node); err != nil {
			return errors.New("npm.cmd 同目录缺少 node.exe")
		}
		if _, err = os.Stat(cli); err != nil {
			return errors.New("找不到 npm-cli.js")
		}
		app.Executable = node
		app.Arguments = append([]string{cli}, app.Arguments...)
	} else if !strings.EqualFold(filepath.Ext(executable), ".exe") {
		return errors.New("启动程序必须是 .exe 或 npm.cmd")
	} else {
		app.Executable = executable
	}
	if app.URL != "" {
		if _, err = loopbackURL(app.URL); err != nil {
			return err
		}
	}
	if app.Health != "" {
		if _, err = loopbackURL(app.Health); err != nil {
			return err
		}
	}
	if app.Timeout < 5000 || app.Timeout > 180000 {
		return errors.New("启动超时应为 5–180 秒")
	}
	return nil
}
func port(raw string) string {
	u, _ := url.Parse(raw)
	if p := u.Port(); p != "" {
		return p
	}
	if u.Scheme == "https" {
		return "443"
	}
	return "80"
}
func listening(raw string) bool {
	u, err := loopbackURL(raw)
	if err != nil {
		return false
	}
	host := u.Hostname()
	if host == "localhost" {
		host = "127.0.0.1"
	}
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(host, port(raw)), 250*time.Millisecond)
	if err != nil && u.Hostname() == "localhost" {
		conn, err = net.DialTimeout("tcp", net.JoinHostPort("::1", port(raw)), 250*time.Millisecond)
	}
	if err == nil {
		_ = conn.Close()
		return true
	}
	return false
}
func healthy(raw string) bool {
	if _, err := loopbackURL(raw); err != nil {
		return false
	}
	transport := &http.Transport{Proxy: nil, DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
		host, p, err := net.SplitHostPort(address)
		if err != nil {
			return nil, err
		}
		if host == "localhost" {
			dialer := &net.Dialer{Timeout: 500 * time.Millisecond}
			conn, err := dialer.DialContext(ctx, network, net.JoinHostPort("127.0.0.1", p))
			if err == nil {
				return conn, nil
			}
			return dialer.DialContext(ctx, network, net.JoinHostPort("::1", p))
		}
		if ip := net.ParseIP(host); ip == nil || !ip.IsLoopback() {
			return nil, errors.New("非回环地址")
		}
		return (&net.Dialer{Timeout: 500 * time.Millisecond}).DialContext(ctx, network, net.JoinHostPort(host, p))
	}}
	defer transport.CloseIdleConnections()
	client := http.Client{Timeout: time.Second, Transport: transport, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Get(raw)
	if err != nil {
		return false
	}
	defer response.Body.Close()
	return response.StatusCode >= 200 && response.StatusCode < 300
}
func readRecord(id string) Record {
	var record Record
	_ = loadJSON("process-"+id+".json", &record)
	return record
}
func fingerprint(app App) string {
	data, _ := json.Marshal(app)
	hash := sha256.Sum256(data)
	return hex.EncodeToString(hash[:])
}

var localURLPattern = regexp.MustCompile(`https?://[^\s<>"'\x1b]+`)

func discoveredURLs(id string) []string {
	// Only inspect the current launch log; launchApp truncates it at startup.
	data, err := os.ReadFile(filepath.Join(root, "app-"+id+".log"))
	if err != nil {
		return nil
	}
	if len(data) > 65536 {
		data = data[len(data)-65536:]
	}
	var result []string
	for _, candidate := range localURLPattern.FindAllString(string(data), -1) {
		candidate = strings.TrimRight(candidate, ".,;)")
		if _, err := loopbackURL(candidate); err == nil {
			result = append(result, candidate)
		}
	}
	return result
}

func effectiveHealth(app App, address string) string {
	if app.Health != "" {
		return app.Health
	}
	return address
}

func (m *Manager) status(app App) Info {
	info := Info{ID: app.ID, Name: app.Name, URL: app.URL, Status: "stopped"}
	record := readRecord(app.ID)
	address := app.URL
	if address == "" {
		address = record.URL
		info.URL = address
	}
	health := effectiveHealth(app, address)
	m.stateMu.Lock()
	state := m.states[app.ID]
	m.stateMu.Unlock()
	if state == "starting" {
		info.Status = "starting"
		return info
	}
	info.Managed = ownedProcess(record)
	if info.Managed {
		if record.Config != fingerprint(app) {
			info.Status = "failed"
			info.Error = "配置已更改，请先停止原服务"
			return info
		}
		if address != "" && ownedListener(address, record) && ownedListener(health, record) && healthy(health) {
			info.Status = "ready"
		} else {
			info.Status = "failed"
			info.Error = "服务未就绪，查看日志或重新启动"
		}
	} else if app.URL != "" && listening(app.URL) {
		info.Status = "port_conflict"
		info.Error = "端口已被其他程序占用"
	} else if record.Error != "" {
		info.Status = "failed"
		info.Error = record.Error
	}
	return info
}
func (m *Manager) start(req Request, app App) Response {
	if err := validateApp(&app); err != nil {
		return fail(req, "APP_CONFIG_INVALID", err.Error())
	}
	info := m.status(app)
	if info.Status == "ready" {
		return success(req, info)
	}
	if info.Managed {
		return fail(req, "HEALTH_CHECK_FAILED", "服务正在运行但未就绪，请查看日志或重新启动")
	}
	if (app.URL != "" && listening(app.URL)) || (app.Health != "" && listening(app.Health)) {
		return fail(req, "PORT_CONFLICT", "端口已被其他程序占用，请修改端口")
	}
	m.state(app.ID, "starting")
	defer m.state(app.ID, "")
	record, err := launchApp(app)
	if err != nil {
		return fail(req, "START_FAILED", "无法启动："+err.Error())
	}
	record.Config = fingerprint(app)
	if err = saveJSON("process-"+app.ID+".json", record); err != nil {
		_ = terminateRecord(record)
		return fail(req, "START_FAILED", "进程记录保存失败")
	}
	deadline := time.Now().Add(time.Duration(app.Timeout) * time.Millisecond)
	for time.Now().Before(deadline) {
		if !ownedProcess(record) {
			record.Error = "启动进程已退出，请查看日志"
			_ = saveJSON("process-"+app.ID+".json", record)
			return fail(req, "START_FAILED", record.Error)
		}
		if app.URL != "" && listening(app.URL) && !ownedListener(app.URL, record) {
			_ = terminateRecord(record)
			record.Error = "端口被其他程序占用"
			_ = saveJSON("process-"+app.ID+".json", record)
			return fail(req, "PORT_CONFLICT", record.Error)
		}
		candidates := []string{app.URL}
		if app.URL == "" {
			candidates = discoveredURLs(app.ID)
		}
		for _, address := range candidates {
			health := effectiveHealth(app, address)
			if address != "" && ownedListener(address, record) && ownedListener(health, record) && healthy(health) {
				record.State = "ready"
				record.URL = address
				if err := saveJSON("process-"+app.ID+".json", record); err != nil {
					_ = terminateRecord(record)
					return fail(req, "START_FAILED", "无法保存应用地址")
				}
				return success(req, Info{ID: app.ID, Name: app.Name, URL: address, Status: "ready", Managed: true})
			}
		}
		time.Sleep(250 * time.Millisecond)
	}
	// 超时只结束本次启动并验证所有权的 Job，允许用户随后重试。
	_ = terminateRecord(record)
	record.Error = "启动超时，请查看日志"
	if app.URL == "" {
		record.Error = "未能识别可访问的本地地址，请查看日志或手动填写地址"
	}
	_ = saveJSON("process-"+app.ID+".json", record)
	return fail(req, "START_TIMEOUT", record.Error)
}
func stopApp(id string) error {
	record := readRecord(id)
	if record.PID == 0 {
		return nil
	}
	if !ownedProcess(record) {
		if processAlive(record.PID) {
			return errors.New("无法确认进程身份，已取消停止")
		}
		record.Error = ""
		record.State = "stopped"
		return saveJSON("process-"+id+".json", record)
	}
	if err := terminateRecord(record); err != nil {
		return err
	}
	record.Error = ""
	record.State = "stopped"
	record.PID = 0
	return saveJSON("process-"+id+".json", record)
}

var secretPattern = regexp.MustCompile(`(?i)(token|password|secret|authorization|api[_-]?key)([\s"':=]+)[^\s,;"']+`)

func readLogs(id string) string {
	file, err := os.Open(filepath.Join(root, "app-"+id+".log"))
	if err != nil {
		return ""
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return ""
	}
	offset := info.Size() - 12000
	if offset < 0 {
		offset = 0
	}
	buf := make([]byte, 12000)
	n, _ := file.ReadAt(buf, offset)
	return secretPattern.ReplaceAllString(string(buf[:n]), "$1$2[已隐藏]")
}
func portNumber(raw string) uint16              { p, _ := strconv.Atoi(port(raw)); return uint16(p) }
func appError(format string, args ...any) error { return fmt.Errorf(format, args...) }
