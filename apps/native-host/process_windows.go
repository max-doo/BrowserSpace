package main

import (
	"encoding/binary"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"unicode/utf16"
	"unsafe"

	"golang.org/x/sys/windows"
)

var kernel = windows.NewLazySystemDLL("kernel32.dll")
var openJob = kernel.NewProc("OpenJobObjectW")
var inJob = kernel.NewProc("IsProcessInJob")
var tcpTable = windows.NewLazySystemDLL("iphlpapi.dll").NewProc("GetExtendedTcpTable")

func jobHandle(name string) (windows.Handle, error) {
	if name == "" {
		return 0, errors.New("没有受管进程记录")
	}
	ptr, _ := windows.UTF16PtrFromString(name)
	value, _, err := openJob.Call(0x1F003F, 0, uintptr(unsafe.Pointer(ptr)))
	if value == 0 {
		return 0, err
	}
	return windows.Handle(value), nil
}
func processInJob(process, job windows.Handle) bool {
	var result int32
	r, _, _ := inJob.Call(uintptr(process), uintptr(job), uintptr(unsafe.Pointer(&result)))
	return r != 0 && result != 0
}
func identity(handle windows.Handle) (uint64, string, error) {
	var created, exit, kernelTime, userTime windows.Filetime
	if err := windows.GetProcessTimes(handle, &created, &exit, &kernelTime, &userTime); err != nil {
		return 0, "", err
	}
	buffer := make([]uint16, 32768)
	size := uint32(len(buffer))
	if err := windows.QueryFullProcessImageName(handle, 0, &buffer[0], &size); err != nil {
		return 0, "", err
	}
	return uint64(created.HighDateTime)<<32 | uint64(created.LowDateTime), windows.UTF16ToString(buffer[:size]), nil
}
func processAlive(pid uint32) bool {
	handle, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(handle)
	var code uint32
	if windows.GetExitCodeProcess(handle, &code) != nil {
		return false
	}
	return code == 259
}
func ownedProcess(record Record) bool {
	if record.PID == 0 || !processAlive(record.PID) {
		return false
	}
	handle, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, record.PID)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(handle)
	created, path, err := identity(handle)
	if err != nil || created != record.Created || !strings.EqualFold(path, record.Executable) {
		return false
	}
	job, err := jobHandle(record.Job)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(job)
	return processInJob(handle, job)
}
func terminateRecord(record Record) error {
	if !ownedProcess(record) {
		return errors.New("进程身份不匹配，已取消停止")
	}
	job, err := jobHandle(record.Job)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(job)
	// 终止已验证的 Job 对象，避免根据可复用 PID 或端口杀进程。
	return windows.TerminateJobObject(job, 0)
}
func launchApp(app App) (Record, error) {
	jobName := `Local\WorkspaceApp-` + randomID()
	ptr, _ := windows.UTF16PtrFromString(jobName)
	job, err := windows.CreateJobObject(nil, ptr)
	if err != nil {
		return Record{}, err
	}
	defer windows.CloseHandle(job)
	logPath := filepath.Join(root, "app-"+app.ID+".log")
	// App 持有 Job 句柄，manager 退出后名称与所有权仍可重新打开。
	if err = windows.SetHandleInformation(job, windows.HANDLE_FLAG_INHERIT, windows.HANDLE_FLAG_INHERIT); err != nil {
		return Record{}, err
	}
	logFile, err := os.OpenFile(logPath, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0600)
	if err != nil {
		return Record{}, err
	}
	defer logFile.Close()
	nullFile, err := os.OpenFile(os.DevNull, os.O_RDONLY, 0)
	if err != nil {
		return Record{}, err
	}
	defer nullFile.Close()
	_ = windows.SetHandleInformation(windows.Handle(logFile.Fd()), windows.HANDLE_FLAG_INHERIT, windows.HANDLE_FLAG_INHERIT)
	_ = windows.SetHandleInformation(windows.Handle(nullFile.Fd()), windows.HANDLE_FLAG_INHERIT, windows.HANDLE_FLAG_INHERIT)
	command := syscall.EscapeArg(app.Executable)
	for _, arg := range app.Arguments {
		command += " " + syscall.EscapeArg(arg)
	}
	executable, _ := windows.UTF16PtrFromString(app.Executable)
	commandLine, _ := windows.UTF16PtrFromString(command)
	directory, _ := windows.UTF16PtrFromString(app.Directory)
	attributes, err := windows.NewProcThreadAttributeList(1)
	if err != nil {
		return Record{}, err
	}
	defer attributes.Delete()
	handles := []windows.Handle{job, windows.Handle(nullFile.Fd()), windows.Handle(logFile.Fd())}
	if err = attributes.Update(windows.PROC_THREAD_ATTRIBUTE_HANDLE_LIST, unsafe.Pointer(&handles[0]), uintptr(len(handles))*unsafe.Sizeof(handles[0])); err != nil {
		return Record{}, err
	}
	startup := windows.StartupInfoEx{StartupInfo: windows.StartupInfo{Cb: uint32(unsafe.Sizeof(windows.StartupInfoEx{})), Flags: windows.STARTF_USESTDHANDLES | windows.STARTF_USESHOWWINDOW, ShowWindow: windows.SW_HIDE, StdInput: windows.Handle(nullFile.Fd()), StdOutput: windows.Handle(logFile.Fd()), StdErr: windows.Handle(logFile.Fd())}, ProcThreadAttributeList: attributes.List()}
	var process windows.ProcessInformation
	var envPointer *uint16
	var environment []uint16
	if len(app.Environment) > 0 {
		entries := map[string]string{}
		for _, entry := range os.Environ() {
			key, _, found := strings.Cut(entry, "=")
			if found && key != "" {
				entries[strings.ToUpper(key)] = entry
			}
		}
		for key, value := range app.Environment {
			entries[strings.ToUpper(key)] = key + "=" + value
		}
		keys := make([]string, 0, len(entries))
		for key := range entries {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		pairs := make([]string, 0, len(keys))
		for _, key := range keys {
			pairs = append(pairs, entries[key])
		}
		environment = utf16.Encode([]rune(strings.Join(pairs, "\x00") + "\x00\x00"))
		envPointer = &environment[0]
	}
	err = windows.CreateProcess(executable, commandLine, nil, nil, true, windows.CREATE_SUSPENDED|windows.CREATE_NO_WINDOW|windows.CREATE_NEW_PROCESS_GROUP|windows.EXTENDED_STARTUPINFO_PRESENT|windows.CREATE_UNICODE_ENVIRONMENT, envPointer, directory, &startup.StartupInfo, &process)
	if err != nil {
		return Record{}, err
	}
	defer windows.CloseHandle(process.Process)
	defer windows.CloseHandle(process.Thread)
	if err = windows.AssignProcessToJobObject(job, process.Process); err != nil {
		_ = windows.TerminateProcess(process.Process, 1)
		return Record{}, err
	}
	created, path, err := identity(process.Process)
	if err != nil {
		_ = windows.TerminateJobObject(job, 1)
		return Record{}, err
	}
	if _, err = windows.ResumeThread(process.Thread); err != nil {
		_ = windows.TerminateJobObject(job, 1)
		return Record{}, err
	}
	return Record{PID: process.ProcessId, Created: created, Executable: path, Job: jobName, State: "starting"}, nil
}
func ownedListener(raw string, record Record) bool {
	job, err := jobHandle(record.Job)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(job)
	target := portNumber(raw)
	u, _ := url.Parse(raw)
	families := []uintptr{windows.AF_INET}
	if u.Hostname() == "::1" {
		families = []uintptr{windows.AF_INET6}
	} else if u.Hostname() == "localhost" {
		families = []uintptr{windows.AF_INET, windows.AF_INET6}
	}
	for _, family := range families {
		var size uint32
		r, _, _ := tcpTable.Call(0, uintptr(unsafe.Pointer(&size)), 0, family, 5, 0)
		if r != 122 && r != 0 {
			continue
		}
		if size < 4 || size > 16*1024*1024 {
			continue
		}
		data := make([]byte, size)
		r, _, _ = tcpTable.Call(uintptr(unsafe.Pointer(&data[0])), uintptr(unsafe.Pointer(&size)), 0, family, 5, 0)
		if r != 0 {
			continue
		}
		rowSize, portOffset, pidOffset, stateOffset := 24, 8, 20, 0
		if family == windows.AF_INET6 {
			rowSize, portOffset, pidOffset, stateOffset = 56, 20, 52, 48
		}
		count := int(binary.LittleEndian.Uint32(data[:4]))
		for i := 0; i < count; i++ {
			start := 4 + i*rowSize
			if start+rowSize > len(data) {
				break
			}
			row := data[start : start+rowSize]
			if family == windows.AF_INET && !(row[4] == 0 && row[5] == 0 && row[6] == 0 && row[7] == 0) && !(row[4] == 127 && row[5] == 0 && row[6] == 0 && row[7] == 1) {
				continue
			}
			if family == windows.AF_INET6 {
				address := row[:16]
				valid := true
				for j := 0; j < 15; j++ {
					if address[j] != 0 {
						valid = false
					}
				}
				if !valid || (address[15] != 0 && address[15] != 1) {
					continue
				}
			}
			if binary.BigEndian.Uint16(row[portOffset:portOffset+2]) != target || binary.LittleEndian.Uint32(row[stateOffset:stateOffset+4]) != 2 {
				continue
			}
			pid := binary.LittleEndian.Uint32(row[pidOffset : pidOffset+4])
			process, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
			if err != nil {
				continue
			}
			owned := processInJob(process, job)
			windows.CloseHandle(process)
			if owned {
				return true
			}
		}
	}
	return false
}
