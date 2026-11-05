package main

import (
	"errors"
	"net"
	"strconv"

	"golang.org/x/sys/windows"
)

func checkAppPorts(req Request) Response {
	var payload struct {
		Ports []int `json:"ports"`
	}
	if decodeStrict(req.Payload, &payload) != nil || len(payload.Ports) == 0 || len(payload.Ports) > 2 {
		return fail(req, "INVALID_REQUEST", "请填写有效的端口")
	}
	unavailable := []int{}
	for _, port := range payload.Ports {
		if port < 1 || port > 65535 {
			return fail(req, "INVALID_REQUEST", "请填写 1 到 65535 之间的端口")
		}
		listener, err := net.Listen("tcp4", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)))
		if err == nil {
			listener.Close()
		} else if errors.Is(err, windows.WSAEACCES) || errors.Is(err, windows.WSAEADDRINUSE) {
			unavailable = append(unavailable, port)
		} else {
			return fail(req, "PORT_CHECK_FAILED", "无法检查端口，请重试")
		}
	}
	return success(req, unavailable)
}
