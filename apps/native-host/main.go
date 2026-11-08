package main

import (
	"bytes"
	"crypto/rand"
	"crypto/subtle"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"

	"golang.org/x/sys/windows"
)

const maxFrame = 64 * 1024

type Request struct {
	Version int             `json:"protocolVersion"`
	ID      string          `json:"requestId"`
	Type    string          `json:"type"`
	Payload json.RawMessage `json:"payload"`
}
type Failure struct {
	Code      string `json:"code"`
	Message   string `json:"message"`
	Retryable bool   `json:"retryable"`
}
type Response struct {
	Version int      `json:"protocolVersion"`
	ID      string   `json:"requestId"`
	OK      bool     `json:"ok"`
	Data    any      `json:"data,omitempty"`
	Error   *Failure `json:"error,omitempty"`
}
type App struct {
	Environment map[string]string `json:"environment,omitempty"`
	ID          string            `json:"appId"`
	Name        string            `json:"displayName"`
	Directory   string            `json:"workingDirectory"`
	Executable  string            `json:"executable"`
	Arguments   []string          `json:"arguments"`
	URL         string            `json:"previewUrl"`
	Health      string            `json:"healthUrl"`
	Timeout     int               `json:"startupTimeoutMs"`
	Approved    bool              `json:"approvedByUser"`
}
type Registry struct {
	Version int   `json:"schemaVersion"`
	Apps    []App `json:"apps"`
}
type Info struct {
	ID      string `json:"appId"`
	Name    string `json:"displayName"`
	URL     string `json:"previewUrl"`
	Status  string `json:"status"`
	Managed bool   `json:"managedByHost"`
	Error   string `json:"error,omitempty"`
}
type Record struct {
	Config     string `json:"configFingerprint"`
	PID        uint32 `json:"pid"`
	Created    uint64 `json:"created"`
	Executable string `json:"executable"`
	Job        string `json:"job"`
	Error      string `json:"error,omitempty"`
	State      string `json:"state"`
	URL        string `json:"previewUrl,omitempty"`
}
type Endpoint struct {
	Address string `json:"address"`
	Token   string `json:"token"`
}

var root string

func dataRoot() string {
	if dir := os.Getenv("WORKSPACE_HOST_DATA"); dir != "" {
		return dir
	}
	browserSpaceDir := filepath.Join(os.Getenv("LOCALAPPDATA"), "BrowserSpace")
	if _, err := os.Stat(browserSpaceDir); err == nil {
		return browserSpaceDir
	}
	tabSpaceDir := filepath.Join(os.Getenv("LOCALAPPDATA"), "TabSpace")
	if _, err := os.Stat(tabSpaceDir); err == nil {
		return tabSpaceDir
	}
	legacyDir := filepath.Join(os.Getenv("LOCALAPPDATA"), "WorkspaceLocalApps")
	if _, err := os.Stat(legacyDir); err == nil {
		return legacyDir
	}
	return browserSpaceDir
}
func randomID() string {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}
func loadJSON(path string, target any) error {
	data, err := os.ReadFile(filepath.Join(root, path))
	if err != nil {
		return err
	}
	return json.Unmarshal(data, target)
}
func saveJSON(path string, value any) error {
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	name := filepath.Join(root, path)
	tmp := name + "." + randomID() + ".tmp"
	if err = os.WriteFile(tmp, data, 0600); err != nil {
		return err
	}
	if err = os.Rename(tmp, name); err != nil {
		_ = os.Remove(tmp)
	}
	return err
}
func fail(req Request, code, message string) Response {
	return Response{Version: 1, ID: req.ID, Error: &Failure{Code: code, Message: message, Retryable: code == "START_TIMEOUT" || code == "START_FAILED"}}
}
func success(req Request, data any) Response {
	return Response{Version: 1, ID: req.ID, OK: true, Data: data}
}
func decodeStrict(data []byte, target any) error {
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return err
	}
	var extra any
	if decoder.Decode(&extra) != io.EOF {
		return errors.New("多余的数据")
	}
	return nil
}
func readFrame(r io.Reader) (Request, error) {
	var size uint32
	if err := binary.Read(r, binary.LittleEndian, &size); err != nil {
		return Request{}, err
	}
	if size == 0 || size > maxFrame {
		return Request{}, errors.New("消息长度超限")
	}
	data := make([]byte, size)
	if _, err := io.ReadFull(r, data); err != nil {
		return Request{}, err
	}
	var req Request
	return req, decodeStrict(data, &req)
}
func writeFrame(w io.Writer, value Response) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	if len(data) > maxFrame {
		data, _ = json.Marshal(fail(Request{ID: value.ID}, "RESPONSE_TOO_LARGE", "返回内容过大"))
	}
	if err = binary.Write(w, binary.LittleEndian, uint32(len(data))); err != nil {
		return err
	}
	_, err = w.Write(data)
	return err
}

func main() {
	root = dataRoot()
	_ = os.MkdirAll(root, 0700)
	if len(os.Args) > 1 && os.Args[1] == "--shutdown" {
		var endpoint Endpoint
		if loadJSON("endpoint.json", &endpoint) == nil && strings.HasPrefix(endpoint.Address, "127.0.0.1:") {
			request, _ := http.NewRequest("POST", "http://"+endpoint.Address+"/shutdown", nil)
			request.Header.Set("Authorization", "Bearer "+endpoint.Token)
			client := http.Client{Timeout: time.Second, Transport: &http.Transport{Proxy: nil}}
			if response, err := client.Do(request); err == nil {
				response.Body.Close()
			}
		}
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "--daemon" {
		if err := serve(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "--initialize" {
		if _, err := os.Stat(filepath.Join(root, "apps.json")); os.IsNotExist(err) {
			_ = saveJSON("apps.json", Registry{Version: 1, Apps: []App{}})
		}
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "--call" {
		req, err := readFrame(os.Stdin)
		if err == nil {
			_ = writeFrame(os.Stdout, forward(req))
		}
		return
	}
	// 每次 Native 调用都验证由安装器写入的具体扩展来源。
	var origins []string
	if len(os.Args) < 2 || loadJSON("origins.json", &origins) != nil {
		return
	}
	allowed := false
	for _, origin := range origins {
		if os.Args[1] == origin {
			allowed = true
		}
	}
	if !allowed {
		return
	}
	for {
		req, err := readFrame(os.Stdin)
		if err != nil {
			return
		}
		if err = writeFrame(os.Stdout, forward(req)); err != nil {
			return
		}
	}
}

func mutex(name string) (func(), error) {
	runtime.LockOSThread()
	locked := false
	defer func() {
		if !locked {
			runtime.UnlockOSThread()
		}
	}()
	token, err := windows.OpenCurrentProcessToken()
	if err != nil {
		return nil, err
	}
	defer token.Close()
	user, err := token.GetTokenUser()
	if err != nil {
		return nil, err
	}
	ptr, _ := windows.UTF16PtrFromString(`Local\WorkspaceLocalApps-` + user.User.Sid.String() + "-" + name)
	handle, err := windows.CreateMutex(nil, false, ptr)
	if err != nil && handle == 0 {
		return nil, err
	}
	result, err := windows.WaitForSingleObject(handle, 200000)
	if err != nil || (result != windows.WAIT_OBJECT_0 && result != windows.WAIT_ABANDONED) {
		windows.CloseHandle(handle)
		return nil, errors.New("操作繁忙，请重试")
	}
	locked = true
	return func() { _ = windows.ReleaseMutex(handle); _ = windows.CloseHandle(handle); runtime.UnlockOSThread() }, nil
}
func rpc(endpoint Endpoint, req Request) (Response, error) {
	if !strings.HasPrefix(endpoint.Address, "127.0.0.1:") || len(endpoint.Token) != 48 {
		return Response{}, errors.New("无效的本地组件地址")
	}
	data, _ := json.Marshal(req)
	request, err := http.NewRequest("POST", "http://"+endpoint.Address+"/rpc", bytes.NewReader(data))
	if err != nil {
		return Response{}, err
	}
	request.Header.Set("Authorization", "Bearer "+endpoint.Token)
	client := http.Client{Timeout: 195 * time.Second, Transport: &http.Transport{Proxy: nil}}
	response, err := client.Do(request)
	if err != nil {
		return Response{}, err
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return Response{}, errors.New("本地组件拒绝请求")
	}
	var result Response
	err = json.NewDecoder(io.LimitReader(response.Body, maxFrame)).Decode(&result)
	return result, err
}
func forward(req Request) Response {
	if req.Version != 1 {
		return fail(req, "PROTOCOL_VERSION_UNSUPPORTED", "请更新本地组件")
	}
	if len(req.ID) == 0 || len(req.ID) > 100 {
		return fail(req, "INVALID_REQUEST", "请求标识无效")
	}
	if req.Type == "PICK_DIRECTORY" {
		var payload struct{}
		if decodeStrict(req.Payload, &payload) != nil {
			return fail(req, "INVALID_REQUEST", "请求格式无效")
		}
		return pickDirectory(req)
	}
	if req.Type == "APP_CHECK_PORTS" {
		return checkAppPorts(req)
	}
	var endpoint Endpoint
	if loadJSON("endpoint.json", &endpoint) == nil {
		if result, err := rpc(endpoint, req); err == nil {
			return result
		}
	}
	release, err := mutex("manager")
	if err != nil {
		return fail(req, "HOST_UNAVAILABLE", err.Error())
	}
	defer release()
	if loadJSON("endpoint.json", &endpoint) == nil {
		if result, err := rpc(endpoint, req); err == nil {
			return result
		}
	}
	executable, err := os.Executable()
	if err != nil {
		return fail(req, "HOST_UNAVAILABLE", "无法定位本地组件")
	}
	command := exec.Command(executable, "--daemon")
	command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_BREAKAWAY_FROM_JOB | windows.DETACHED_PROCESS | windows.CREATE_NEW_PROCESS_GROUP}
	logFile, _ := os.OpenFile(filepath.Join(root, "manager.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0600)
	if logFile != nil {
		defer logFile.Close()
		command.Stdout = logFile
		command.Stderr = logFile
	}
	if err = command.Start(); err != nil {
		command = exec.Command(executable, "--daemon")
		command.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.DETACHED_PROCESS | windows.CREATE_NEW_PROCESS_GROUP}
		if logFile != nil {
			command.Stdout = logFile
			command.Stderr = logFile
		}
		err = command.Start()
	}
	if err != nil {
		return fail(req, "HOST_UNAVAILABLE", "无法创建独立管理进程："+err.Error())
	}
	_ = command.Process.Release()
	for i := 0; i < 50; i++ {
		time.Sleep(100 * time.Millisecond)
		if loadJSON("endpoint.json", &endpoint) == nil {
			if result, err := rpc(endpoint, req); err == nil {
				return result
			}
		}
	}
	return fail(req, "HOST_UNAVAILABLE", "本地管理进程未响应")
}

type Manager struct {
	registryMu sync.Mutex
	stateMu    sync.Mutex
	locks      sync.Map
	states     map[string]string
}

func serve() error {
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer listener.Close()
	endpoint := Endpoint{Address: listener.Addr().String(), Token: randomID()}
	if err = saveJSON("endpoint.json", endpoint); err != nil {
		return err
	}
	manager := &Manager{states: make(map[string]string)}
	var server *http.Server
	server = &http.Server{ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 195 * time.Second, MaxHeaderBytes: 8192, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if (r.URL.Path != "/rpc" && r.URL.Path != "/shutdown") || r.Method != "POST" || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+endpoint.Token)) != 1 {
			http.Error(w, "denied", 403)
			return
		}
		if r.URL.Path == "/shutdown" {
			w.WriteHeader(200)
			go func() { time.Sleep(50 * time.Millisecond); _ = server.Close() }()
			return
		}
		body, err := io.ReadAll(io.LimitReader(r.Body, maxFrame+1))
		if err != nil || len(body) > maxFrame {
			http.Error(w, "invalid", 400)
			return
		}
		var req Request
		if decodeStrict(body, &req) != nil {
			http.Error(w, "invalid", 400)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(manager.handle(req))
	})}
	return server.Serve(listener)
}
func (m *Manager) registry() (Registry, error) {
	var registry Registry
	err := loadJSON("apps.json", &registry)
	return registry, err
}
func (m *Manager) state(id, state string) {
	m.stateMu.Lock()
	defer m.stateMu.Unlock()
	if state == "" {
		delete(m.states, id)
	} else {
		m.states[id] = state
	}
}

var appIDPattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,80}$`)

func (m *Manager) handle(req Request) Response {
	if req.Version != 1 {
		return fail(req, "PROTOCOL_VERSION_UNSUPPORTED", "请更新本地组件")
	}
	var payload struct {
		ID     string `json:"appId"`
		Config *App   `json:"config,omitempty"`
	}
	if decodeStrict(req.Payload, &payload) != nil {
		return fail(req, "INVALID_REQUEST", "请求格式无效")
	}
	if req.Type != "APP_LIST" && !appIDPattern.MatchString(payload.ID) && payload.Config == nil {
		return fail(req, "INVALID_REQUEST", "应用标识无效")
	}
	m.registryMu.Lock()
	registry, err := m.registry()
	m.registryMu.Unlock()
	if err != nil {
		return fail(req, "APP_CONFIG_INVALID", "无法读取应用配置")
	}
	if req.Type == "APP_REGISTER" {
		if payload.Config == nil {
			return fail(req, "APP_CONFIG_INVALID", "缺少项目配置")
		}
		app := *payload.Config
		if err = validateApp(&app); err != nil {
			return fail(req, "APP_CONFIG_INVALID", err.Error())
		}
		lock, _ := m.locks.LoadOrStore(app.ID, &sync.Mutex{})
		lock.(*sync.Mutex).Lock()
		defer lock.(*sync.Mutex).Unlock()
		m.registryMu.Lock()
		defer m.registryMu.Unlock()
		registry, err = m.registry()
		if err != nil {
			return fail(req, "APP_CONFIG_INVALID", "配置读取失败")
		}
		found := false
		for i, old := range registry.Apps {
			if old.ID == app.ID {
				if m.status(old).Managed {
					return fail(req, "APP_RUNNING", "请先停止应用再修改配置")
				}
				registry.Apps[i] = app
				found = true
			}
		}
		if !found {
			registry.Apps = append(registry.Apps, app)
		}
		if len(registry.Apps) > 500 {
			return fail(req, "APP_CONFIG_INVALID", "应用数量超限")
		}
		if err = saveJSON("apps.json", registry); err != nil {
			return fail(req, "APP_CONFIG_INVALID", "保存失败")
		}
		return success(req, m.status(app))
	}
	if req.Type == "APP_LIST" {
		result := []Info{}
		for _, app := range registry.Apps {
			result = append(result, m.status(app))
		}
		return success(req, result)
	}
	var app App
	found := false
	for _, candidate := range registry.Apps {
		if candidate.ID == payload.ID {
			app = candidate
			found = true
			break
		}
	}
	if !found {
		return fail(req, "APP_NOT_FOUND", "应用不存在")
	}
	if req.Type == "APP_STATUS" {
		return success(req, m.status(app))
	}
	if req.Type == "APP_CONFIG" {
		return success(req, app)
	}
	if req.Type == "APP_LOGS" {
		text := readLogs(app.ID)
		for _, value := range app.Environment {
			if len(value) >= 3 {
				text = strings.ReplaceAll(text, value, "[已隐藏]")
			}
		}
		return success(req, map[string]string{"text": text})
	}
	lock, _ := m.locks.LoadOrStore(app.ID, &sync.Mutex{})
	lock.(*sync.Mutex).Lock()
	defer lock.(*sync.Mutex).Unlock()
	// manager 内按应用串行；所有 gateway 由同一按用户命名互斥启动的 manager 处理。
	m.registryMu.Lock()
	latest, readErr := m.registry()
	m.registryMu.Unlock()
	if readErr != nil {
		return fail(req, "APP_CONFIG_INVALID", "配置读取失败")
	}
	found = false
	for _, current := range latest.Apps {
		if current.ID == app.ID {
			app = current
			found = true
			break
		}
	}
	if !found {
		return fail(req, "APP_NOT_FOUND", "应用不存在")
	}
	switch req.Type {
	case "APP_START":
		return m.start(req, app)
	case "APP_STOP":
		if err = stopApp(app.ID); err != nil {
			return fail(req, "PROCESS_NOT_OWNED", err.Error())
		}
		m.state(app.ID, "")
		return success(req, m.status(app))
	case "APP_UNREGISTER":
		if ownedProcess(readRecord(app.ID)) {
			return fail(req, "APP_RUNNING", "请先停止应用再删除配置")
		}
		m.registryMu.Lock()
		defer m.registryMu.Unlock()
		registry, err = m.registry()
		if err != nil {
			return fail(req, "APP_CONFIG_INVALID", "配置读取失败")
		}
		next := []App{}
		for _, a := range registry.Apps {
			if a.ID != app.ID {
				next = append(next, a)
			}
		}
		registry.Apps = next
		if err = saveJSON("apps.json", registry); err != nil {
			return fail(req, "APP_CONFIG_INVALID", "保存失败")
		}
		return success(req, map[string]bool{"removed": true})
	default:
		return fail(req, "OPERATION_NOT_SUPPORTED", "不支持此操作")
	}
}
