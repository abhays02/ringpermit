// RingPermit-side interoperability probe using the relay's own Go dependency graph.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/a2aproject/a2a-go/v2/a2a"
	"github.com/a2aproject/a2a-go/v2/a2aclient"
	"net/http"
	"os"
	"time"
)

const origin = "http://127.0.0.1:17412"

type localTransport struct{}

func (localTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Scheme != "http" || r.URL.Host != "127.0.0.1:17412" {
		return nil, fmt.Errorf("unexpected origin")
	}
	r.Header.Set("Authorization", "Bearer "+os.Getenv("RP_CLIENT"))
	r.Header.Set("A2A-Version", "1.0")
	return http.DefaultTransport.RoundTrip(r)
}
func check(err error) {
	if err != nil {
		panic(err)
	}
}
func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "Usage: client <relay-id>")
		os.Exit(2)
	}
	h := &http.Client{Transport: localTransport{}, Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	r, e := h.Get(origin + "/api/.well-known/ringpermit/agent-card.json")
	check(e)
	defer r.Body.Close()
	var card a2a.AgentCard
	check(json.NewDecoder(r.Body).Decode(&card))
	ctx := context.Background()
	client, e := a2aclient.NewFromCard(ctx, &card, a2aclient.WithJSONRPCTransport(h))
	check(e)
	res, e := client.SendMessage(ctx, &a2a.SendMessageRequest{Message: a2a.NewMessage(a2a.MessageRoleUser, a2a.NewTextPart("status "+os.Args[1]))})
	check(e)
	task := res.(*a2a.Task)
	if task.Status.State != a2a.TaskStateCompleted {
		panic("command failed")
	}
	fmt.Println(task.Artifacts[0].Parts[0].Text())
}
