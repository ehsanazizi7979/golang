module greenlight.alexedwards.net

go 1.16

require (
	github.com/felixge/httpsnoop v1.0.1
	github.com/go-mail/mail/v2 v2.3.0
	github.com/julienschmidt/httprouter v1.3.0
	github.com/lib/pq v1.10.0
	github.com/tomasen/realip v0.0.0-20180522021738-f0c99a92ddce
	golang.org/x/crypto v0.0.0-20210314154223-e6e6c4f2bb5b
	golang.org/x/time v0.0.0-20210220033141-f8bda1e9f3ba
	gopkg.in/alexcesaro/quotedprintable.v3 v3.0.0-20150716171945-2caba252f4dc // indirect
)

// The versions above match the book (chapter 11: `go get golang.org/x/time/rate@latest`,
// chapter 13: `go get golang.org/x/crypto/bcrypt@latest`). In this offline sandbox
// proxy.golang.org and golang.org are unreachable, so the module sources (from the
// official github.com/golang/time and github.com/golang/crypto mirrors) live locally.
replace golang.org/x/time => ./third_party/x-time

replace golang.org/x/crypto => ./third_party/x-crypto

replace github.com/go-mail/mail/v2 => ./third_party/x-mail

replace gopkg.in/alexcesaro/quotedprintable.v3 => ./third_party/quotedprintable

// Chapter 19: httpsnoop wraps http.ResponseWriter to capture status code, bytes
// written and duration (book: `go get github.com/felixge/httpsnoop@v1.0.1`).
replace github.com/felixge/httpsnoop => ./third_party/httpsnoop

// Chapter 20: realip extracts the client IP from X-Forwarded-For/X-Real-IP
// (needed once Caddy sits in front of the API).
replace github.com/tomasen/realip => ./third_party/realip
