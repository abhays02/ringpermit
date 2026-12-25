package main

import (
	"context"
	"errors"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/abhays02/ringpermit/internal/relay"
	"github.com/abhays02/ringpermit/web"
)

func main() {
	dataDir := os.Getenv("RINGPERMIT_DATA_DIR")
	if dataDir == "" {
		dataDir = "./data"
	}
	addr := os.Getenv("RINGPERMIT_ADDR")
	if addr == "" {
		if port := os.Getenv("PORT"); port != "" {
			addr = "0.0.0.0:" + port
		} else {
			addr = "127.0.0.1:8080"
		}
	}
	hostname, port, err := net.SplitHostPort(addr)
	if err != nil {
		log.Fatal("invalid bind address")
	}
	public := os.Getenv("RINGPERMIT_PUBLIC_URL")
	if public == "" {
		if domain := os.Getenv("RAILWAY_PUBLIC_DOMAIN"); domain != "" {
			public = "https://" + domain
		} else if hostname == "127.0.0.1" || hostname == "localhost" || hostname == "::1" {
			public = "http://" + net.JoinHostPort(hostname, port)
		}
	}
	store, err := relay.Open(dataDir, nil)
	if err != nil {
		log.Fatal("could not open private data directory: ", err)
	}
	ui, err := fs.Sub(web.FS, "public")
	if err != nil {
		log.Fatal("embedded web assets unavailable")
	}
	handler, err := relay.NewHandler(store, os.Getenv("RINGPERMIT_AGENT_TOKEN"), os.Getenv("RINGPERMIT_OWNER_TOKEN"), public, http.FileServer(http.FS(ui)))
	if err != nil {
		log.Fatal(err)
	}
	srv := &http.Server{Addr: addr, Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32 << 10}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		deadline, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = srv.Shutdown(deadline)
	}()
	log.Printf("RingPermit local alpha listening on %s; live phone delivery disabled", addr)
	if public != "" {
		log.Printf("A2A card configured at %s/.well-known/agent-card.json", strings.TrimSuffix(public, "/"))
	}
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal("server stopped")
	}
}
