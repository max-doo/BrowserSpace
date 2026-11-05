package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"golang.org/x/sys/windows"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
	"unsafe"
)

func TestNativeGatewayAndManagerRestart(t *testing.T) {
	root = t.TempDir()
	t.Setenv("WORKSPACE_HOST_DATA", root)
	binaryPath := filepath.Join(root, "host.exe")
	build := exec.Command("go", "build", "-o", binaryPath, ".")
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build: %s %v", output, err)
	}
	origin := "chrome-extension://" + strings.Repeat("a", 32) + "/"
	if err := saveJSON("origins.json", []string{origin}); err != nil {
		t.Fatal(err)
	}
	_ = saveJSON("apps.json", Registry{Version: 1, Apps: []App{}})
	call := func(kind string, payload any) Response {
		t.Helper()
		req := testRequest(kind, payload)
		data, _ := json.Marshal(req)
		var frame bytes.Buffer
		_ = binary.Write(&frame, binary.LittleEndian, uint32(len(data)))
		frame.Write(data)
		command := exec.Command(binaryPath, origin)
		command.Stdin = &frame
		output, err := command.Output()
		if err != nil {
			t.Fatal(err)
		}
		if len(output) < 4 {
			t.Fatal("no native response")
		}
		var response Response
		if err = json.Unmarshal(output[4:], &response); err != nil {
			t.Fatal(err)
		}
		if response.ID != req.ID {
			t.Fatal("request correlation lost")
		}
		return response
	}
	defer func() { _ = exec.Command(binaryPath, "--shutdown").Run(); time.Sleep(150 * time.Millisecond) }()
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	busy := call("APP_CHECK_PORTS", map[string][]int{"ports": {port}})
	listener.Close()
	if ports, ok := busy.Data.([]any); !busy.OK || !ok || len(ports) != 1 || ports[0] != float64(port) {
		t.Fatalf("port check did not reject a listening port: %+v", busy)
	}
	t.Setenv("WORKSPACE_FIXTURE_PORT", fmt.Sprint(port))
	executable, _ := os.Executable()
	app := App{ID: "gateway", Name: "Gateway fixture", Directory: root, Executable: executable, Arguments: []string{"-test.run=^TestHelperWebServer$"}, URL: fmt.Sprintf("http://127.0.0.1:%d/", port), Timeout: 5000, Approved: true}
	if result := call("APP_REGISTER", map[string]any{"config": app}); !result.OK {
		t.Fatalf("register %+v", result.Error)
	}
	defer call("APP_STOP", map[string]string{"appId": app.ID})
	_ = exec.Command(binaryPath, "--shutdown").Run()
	time.Sleep(150 * time.Millisecond)
	underJob := gatewayUnderJob(t, binaryPath, origin, testRequest("APP_START", map[string]string{"appId": app.ID}))
	if !underJob.OK {
		t.Fatalf("breakaway gateway: %+v", underJob.Error)
	}
	for i := 0; i < 4; i++ {
		if result := call("APP_START", map[string]string{"appId": app.ID}); !result.OK {
			t.Fatalf("start %+v", result.Error)
		}
	}
	before := readRecord(app.ID)
	if !ownedProcess(before) {
		t.Fatal("gateway exit lost service")
	}
	_ = exec.Command(binaryPath, "--shutdown").Run()
	time.Sleep(150 * time.Millisecond)
	result := call("APP_STATUS", map[string]string{"appId": app.ID})
	if !result.OK {
		t.Fatalf("restart %+v", result.Error)
	}
	data, _ := json.Marshal(result.Data)
	var info Info
	_ = json.Unmarshal(data, &info)
	if info.Status != "ready" || !info.Managed {
		t.Fatalf("restart state %+v", info)
	}
	if readRecord(app.ID).PID != before.PID {
		t.Fatal("duplicated service after manager restart")
	}
	invalid := exec.Command(binaryPath, "chrome-extension://untrusted/")
	invalid.Stdin = strings.NewReader("ignored")
	output, _ := invalid.Output()
	if len(output) != 0 {
		t.Fatal("accepted untrusted origin")
	}
}

// 模拟 Chrome 的 Native Host Job：关闭父 Job 会回收其成员；manager 必须独立存活。
func gatewayUnderJob(t *testing.T, binaryPath, origin string, req Request) Response {
	t.Helper()
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(job)
	limits := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{BasicLimitInformation: windows.JOBOBJECT_BASIC_LIMIT_INFORMATION{LimitFlags: windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | windows.JOB_OBJECT_LIMIT_BREAKAWAY_OK}}
	if _, err = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation, uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits))); err != nil {
		t.Fatal(err)
	}
	input, err := os.CreateTemp(root, "gateway-input")
	if err != nil {
		t.Fatal(err)
	}
	defer input.Close()
	output, err := os.CreateTemp(root, "gateway-output")
	if err != nil {
		t.Fatal(err)
	}
	defer output.Close()
	data, _ := json.Marshal(req)
	_ = binary.Write(input, binary.LittleEndian, uint32(len(data)))
	_, _ = input.Write(data)
	_, _ = input.Seek(0, 0)
	_ = windows.SetHandleInformation(windows.Handle(input.Fd()), windows.HANDLE_FLAG_INHERIT, windows.HANDLE_FLAG_INHERIT)
	_ = windows.SetHandleInformation(windows.Handle(output.Fd()), windows.HANDLE_FLAG_INHERIT, windows.HANDLE_FLAG_INHERIT)
	executable, _ := windows.UTF16PtrFromString(binaryPath)
	command, _ := windows.UTF16PtrFromString(syscall.EscapeArg(binaryPath) + " " + syscall.EscapeArg(origin))
	startup := windows.StartupInfo{Cb: uint32(unsafe.Sizeof(windows.StartupInfo{})), Flags: windows.STARTF_USESTDHANDLES, StdInput: windows.Handle(input.Fd()), StdOutput: windows.Handle(output.Fd()), StdErr: windows.Handle(output.Fd())}
	var process windows.ProcessInformation
	if err = windows.CreateProcess(executable, command, nil, nil, true, windows.CREATE_SUSPENDED|windows.CREATE_NO_WINDOW, nil, nil, &startup, &process); err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(process.Process)
	defer windows.CloseHandle(process.Thread)
	if err = windows.AssignProcessToJobObject(job, process.Process); err != nil {
		_ = windows.TerminateProcess(process.Process, 1)
		t.Fatal(err)
	}
	if _, err = windows.ResumeThread(process.Thread); err != nil {
		t.Fatal(err)
	}
	result, err := windows.WaitForSingleObject(process.Process, 20000)
	if err != nil || result != windows.WAIT_OBJECT_0 {
		t.Fatal("gateway did not exit")
	}
	_, _ = output.Seek(0, 0)
	var size uint32
	if err = binary.Read(output, binary.LittleEndian, &size); err != nil {
		t.Fatal(err)
	}
	if size > maxFrame {
		t.Fatal("invalid gateway response")
	}
	response := make([]byte, size)
	_, _ = output.Read(response)
	var parsed Response
	if err = json.Unmarshal(response, &parsed); err != nil {
		t.Fatal(err)
	}
	return parsed
}
