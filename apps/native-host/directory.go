package main

import (
	"os/exec"
	"syscall"
)

// The native messaging gateway opens the picker directly, so a dialog left open
// does not block or time out a request to the long-running manager.
func pickDirectory(req Request) Response {
	const script = `Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $dialog = New-Object System.Windows.Forms.FolderBrowserDialog; $dialog.Description = '选择项目目录'; try { if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dialog.SelectedPath) } } finally { $dialog.Dispose() }`
	cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-STA", "-Command", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	output, err := cmd.Output()
	if err != nil {
		return fail(req, "DIRECTORY_PICKER_FAILED", "无法打开文件夹选择器，请手动输入项目目录")
	}
	return success(req, map[string]string{"path": string(output)})
}
