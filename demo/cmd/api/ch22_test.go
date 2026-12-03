package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestChapter22Validation(t *testing.T) {
	app := &application{}
	tests := []struct {
		name, method, body string
		handler            http.HandlerFunc
		status             int
	}{
		{"invalid reset email", http.MethodPost, `{"email":"bad"}`, app.requestResetV22, 422},
		{"invalid activation email", http.MethodPost, `{"email":"bad"}`, app.requestActivationV22, 422},
		{"invalid password and token", http.MethodPut, `{"password":"short","token":"bad"}`, app.updateUserPasswordV22, 422},
		{"malformed body", http.MethodPost, `{`, app.requestResetV22, 400},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := httptest.NewRecorder()
			r := httptest.NewRequest(tt.method, "/", strings.NewReader(tt.body))
			tt.handler(w, r)
			if w.Code != tt.status {
				t.Fatalf("status = %d, want %d: %s", w.Code, tt.status, w.Body.String())
			}
		})
	}
}
