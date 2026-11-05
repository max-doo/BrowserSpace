package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"golang.org/x/sys/windows"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestHelperWebServer(t *testing.T) {
	if os.Getenv("WORKSPACE_FIXTURE_PORT") == "" {
		return
	}
	fmt.Println("fixture started token=do-not-expose")
	if os.Getenv("WORKSPACE_FIXTURE_DISCOVER") == "1" {
		listener, err := net.Listen("tcp4", "127.0.0.1:"+os.Getenv("WORKSPACE_FIXTURE_PORT"))
		if err != nil {
			os.Exit(1)
		}
		fmt.Printf("Local: http://127.0.0.1:%s/\n", os.Getenv("WORKSPACE_FIXTURE_PORT"))
		_ = http.Serve(listener, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("ready")) }))
		os.Exit(0)
	}
	server := &http.Server{Addr: "127.0.0.1:" + os.Getenv("WORKSPACE_FIXTURE_PORT"), Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write([]byte("ready" + os.Getenv("WORKSPACE_CUSTOM"))) })}
	_ = server.ListenAndServe()
	os.Exit(0)
}
func TestHelperWait(t *testing.T) {
	if os.Getenv("WORKSPACE_FIXTURE_WAIT") == "1" {
		time.Sleep(30 * time.Second)
		os.Exit(0)
	}
}
func TestFailedAndTimedOutStarts(t *testing.T) {
	root = t.TempDir()
	t.Setenv("WORKSPACE_FIXTURE_WAIT", "1")
	_ = saveJSON("apps.json", Registry{Version: 1, Apps: []App{}})
	listener, _ := net.Listen("tcp4", "127.0.0.1:0")
	port := listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	executable, _ := os.Executable()
	manager := &Manager{states: make(map[string]string)}
	app := App{ID: "failure", Name: "Failure fixture", Directory: root, Executable: executable, Arguments: []string{"-test.run=^TestFrames$"}, URL: fmt.Sprintf("http://127.0.0.1:%d/", port), Timeout: 5000, Approved: true}
	if response := manager.handle(testRequest("APP_REGISTER", map[string]any{"config": app})); !response.OK {
		t.Fatal(response.Error)
	}
	response := manager.handle(testRequest("APP_START", map[string]string{"appId": app.ID}))
	if response.Error == nil || response.Error.Code != "START_FAILED" {
		t.Fatalf("expected early failure %+v", response)
	}
	app.Arguments = []string{"-test.run=^TestHelperWait$"}
	if response = manager.handle(testRequest("APP_REGISTER", map[string]any{"config": app})); !response.OK {
		t.Fatal(response.Error)
	}
	response = manager.handle(testRequest("APP_START", map[string]string{"appId": app.ID}))
	if response.Error == nil || response.Error.Code != "START_TIMEOUT" {
		t.Fatalf("expected timeout %+v", response)
	}
	record := readRecord(app.ID)
	deadline := time.Now().Add(time.Second)
	for processAlive(record.PID) && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if processAlive(record.PID) {
		t.Fatal("timed out owned job left running")
	}
}
func testRequest(kind string, value any) Request {
	payload, _ := json.Marshal(value)
	return Request{Version: 1, ID: randomID(), Type: kind, Payload: payload}
}
func TestFrames(t *testing.T) {
	for _, size := range []uint32{0, maxFrame + 1} {
		var buf bytes.Buffer
		_ = binary.Write(&buf, binary.LittleEndian, size)
		if _, err := readFrame(&buf); err == nil {
			t.Fatal("accepted invalid length")
		}
	}
	req := testRequest("APP_LIST", map[string]string{})
	data, _ := json.Marshal(req)
	var buf bytes.Buffer
	_ = binary.Write(&buf, binary.LittleEndian, uint32(len(data)))
	buf.Write(data)
	result, err := readFrame(&buf)
	if err != nil || result.ID != req.ID {
		t.Fatal(err)
	}
	if decodeStrict([]byte(`{"appId":"a","command":"cmd.exe"}`), &struct {
		ID string `json:"appId"`
	}{}) == nil {
		t.Fatal("accepted unknown command")
	}
}
func TestLoopbackPolicy(t *testing.T) {
	for _, url := range []string{"https://example.com/", "file:///C:/test", "http://127.0.0.1.example.com/", "http://user:password@localhost/"} {
		if _, err := loopbackURL(url); err == nil {
			t.Fatalf("allowed %s", url)
		}
	}
	for _, url := range []string{"http://127.0.0.1:1234/", "http://[::1]:1234/", "http://localhost:1234/"} {
		if _, err := loopbackURL(url); err != nil {
			t.Fatal(err)
		}
	}
}
func TestManagedProcessLifecycle(t *testing.T) {
	root = t.TempDir()
	if err := saveJSON("apps.json", Registry{Version: 1, Apps: []App{}}); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	t.Setenv("WORKSPACE_FIXTURE_PORT", fmt.Sprint(port))
	executable, _ := os.Executable()
	app := App{ID: "fixture", Name: "Fixture", Directory: root, Executable: executable, Arguments: []string{"-test.run=^TestHelperWebServer$"}, URL: fmt.Sprintf("http://127.0.0.1:%d/", port), Timeout: 5000, Approved: true}
	app.Environment = map[string]string{"WORKSPACE_CUSTOM": "configured-value"}
	app.Health = app.URL
	manager := &Manager{states: make(map[string]string)}
	result := manager.handle(testRequest("APP_REGISTER", map[string]any{"config": app}))
	if !result.OK {
		t.Fatalf("register: %+v", result.Error)
	}
	defer stopApp(app.ID)
	t.Cleanup(func() {
		record := readRecord(app.ID)
		if record.PID != 0 {
			handle, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION|windows.PROCESS_TERMINATE|windows.SYNCHRONIZE, false, record.PID)
			if err == nil {
				defer windows.CloseHandle(handle)
				created, path, _ := identity(handle)
				if created == record.Created && strings.EqualFold(path, record.Executable) {
					_ = windows.TerminateProcess(handle, 0)
					_, _ = windows.WaitForSingleObject(handle, 2000)
				}
			}
		}
	})
	var wg sync.WaitGroup
	responses := make(chan Response, 5)
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			responses <- manager.handle(testRequest("APP_START", map[string]string{"appId": app.ID}))
		}()
	}
	wg.Wait()
	close(responses)
	for response := range responses {
		if !response.OK {
			r := readRecord(app.ID)
			job, jobErr := jobHandle(r.Job)
			if job != 0 {
				windows.CloseHandle(job)
			}
			handle, openErr := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, r.PID)
			var created uint64
			var path string
			var identityErr error
			if openErr == nil {
				created, path, identityErr = identity(handle)
				windows.CloseHandle(handle)
			}
			t.Fatalf("start: %+v record=%+v alive=%v joberr=%v openerr=%v created=%d path=%s identityerr=%v", response.Error, r, processAlive(r.PID), jobErr, openErr, created, path, identityErr)
		}
	}
	record := readRecord(app.ID)
	if !ownedProcess(record) || !ownedListener(app.URL, record) {
		t.Fatal("process/job/listener ownership missing")
	}
	response, err := http.Get(app.URL)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(response.Body)
	response.Body.Close()
	if !strings.Contains(string(body), "configured-value") {
		t.Fatal("environment override did not reach child process")
	}
	tampered := record
	tampered.Created++
	if ownedProcess(tampered) {
		t.Fatal("accepted reused identity")
	}
	if err := terminateRecord(tampered); err == nil {
		t.Fatal("terminated mismatched identity")
	}
	if !strings.Contains(readLogs(app.ID), "[已隐藏]") || strings.Contains(readLogs(app.ID), "do-not-expose") {
		t.Fatal("log secret not redacted")
	}
	unapproved := app
	unapproved.Approved = false
	if response := manager.start(testRequest("APP_START", map[string]string{"appId": app.ID}), unapproved); response.Error == nil || response.Error.Code != "APP_CONFIG_INVALID" {
		t.Fatal("running service bypassed user approval")
	}
	changed := app
	changed.Name = "Changed configuration"
	if status := manager.status(changed); status.Status != "failed" || !status.Managed {
		t.Fatal("changed configuration silently reused service")
	}
	// 新 manager 没有 RAM 状态，仍能恢复记录与命名 Job。
	restarted := &Manager{states: make(map[string]string)}
	if restarted.status(app).Status != "ready" {
		t.Fatal("manager restart lost managed service")
	}
	payload := map[string]string{"appId": app.ID}
	if response := restarted.handle(testRequest("APP_UNREGISTER", payload)); response.OK || response.Error == nil || response.Error.Code != "APP_RUNNING" {
		t.Fatalf("unregister must retain a running app: %+v", response)
	}
	if response := restarted.handle(testRequest("APP_STOP", map[string]string{"appId": app.ID})); !response.OK {
		t.Fatalf("stop: %+v", response.Error)
	}
	deadline := time.Now().Add(time.Second)
	for processAlive(record.PID) && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if processAlive(record.PID) {
		t.Fatal("owned job not stopped")
	}
	// 相同端口已有陌生服务时，不启动、不停止该服务。
	outsider, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		t.Fatal(err)
	}
	defer outsider.Close()
	conflict := restarted.handle(testRequest("APP_START", map[string]string{"appId": app.ID}))
	if conflict.Error == nil || conflict.Error.Code != "PORT_CONFLICT" {
		t.Fatalf("unknown listener accepted: %+v", conflict)
	}
	if _, err := os.Stat(filepath.Join(root, "apps.json")); err != nil {
		t.Fatal(err)
	}
	if response := restarted.handle(testRequest("APP_UNREGISTER", payload)); !response.OK {
		t.Fatalf("unregister after stop: %+v", response.Error)
	}
}

func TestAutomaticAddressLifecycle(t *testing.T) {
	root = t.TempDir()
	if err := saveJSON("apps.json", Registry{Version: 1, Apps: []App{}}); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	t.Setenv("WORKSPACE_FIXTURE_PORT", fmt.Sprint(port))
	t.Setenv("WORKSPACE_FIXTURE_DISCOVER", "1")
	executable, _ := os.Executable()
	app := App{ID: "automatic", Name: "Automatic", Directory: root, Executable: executable, Arguments: []string{"-test.run=^TestHelperWebServer$"}, Timeout: 5000, Approved: true}
	manager := &Manager{states: make(map[string]string)}
	if response := manager.handle(testRequest("APP_REGISTER", map[string]any{"config": app})); !response.OK {
		t.Fatal(response.Error)
	}
	defer stopApp(app.ID)
	response := manager.handle(testRequest("APP_START", map[string]string{"appId": app.ID}))
	if !response.OK {
		t.Fatalf("start: %+v", response.Error)
	}
	expected := fmt.Sprintf("http://127.0.0.1:%d/", port)
	if info := response.Data.(Info); info.URL != expected || info.Status != "ready" {
		t.Fatalf("unexpected info: %+v", info)
	}
	response = manager.handle(testRequest("APP_STATUS", map[string]string{"appId": app.ID}))
	if info := response.Data.(Info); info.URL != expected || info.Status != "ready" {
		t.Fatalf("unexpected status: %+v", info)
	}
	response = manager.handle(testRequest("APP_CONFIG", map[string]string{"appId": app.ID}))
	if response.Data.(App).URL != "" {
		t.Fatal("automatic configuration overwritten")
	}
	if err := stopApp(app.ID); err != nil {
		t.Fatal(err)
	}
	listener, err = net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	newPort := listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	if newPort == port {
		t.Skip("system reused the previous port")
	}
	t.Setenv("WORKSPACE_FIXTURE_PORT", fmt.Sprint(newPort))
	response = manager.handle(testRequest("APP_START", map[string]string{"appId": app.ID}))
	if !response.OK {
		t.Fatalf("restart: %+v", response.Error)
	}
	if info := response.Data.(Info); info.URL != fmt.Sprintf("http://127.0.0.1:%d/", newPort) {
		t.Fatalf("address not updated: %+v", info)
	}
}

func TestDiscoverURLs(t *testing.T) {
	root = t.TempDir()
	text := "http://localhost.evil:1234/ http://example.com/ http://127.0.0.1:8888/\nLocal: http://localhost:5173/"
	if err := os.WriteFile(filepath.Join(root, "app-test.log"), []byte(text), 0600); err != nil {
		t.Fatal(err)
	}
	urls := discoveredURLs("test")
	if len(urls) != 2 || urls[0] != "http://127.0.0.1:8888/" || urls[1] != "http://localhost:5173/" {
		t.Fatalf("unexpected URLs: %v", urls)
	}
}

func TestDirectoryPickerRejectsUnexpectedPayload(t *testing.T) {
	response := forward(testRequest("PICK_DIRECTORY", map[string]string{"command": "unexpected"}))
	if response.OK || response.Error == nil || response.Error.Code != "INVALID_REQUEST" {
		t.Fatalf("unexpected response: %+v", response)
	}
}
