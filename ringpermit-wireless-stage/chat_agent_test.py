"""Synthetic adapter tests; never contacts an actual Worker."""
import unittest
from unittest.mock import patch
from chat_agent import bind_chat

ID="12345678-1234-4234-8234-123456789abc"
TOKEN="synthetic-private-agent-token-for-test"
class ChatAgentTest(unittest.TestCase):
 def setUp(self):
  self.stub=patch("chat_agent.api").start()
  self.addCleanup(patch.stopall)
  self.tool=bind_chat(ID,TOKEN)
 def receipt(self,kind="text",text="hello",event="stable",seq=1,actor="agent",cid=ID):
  return dict(conversation_id=cid,seq=seq,actor=actor,kind=kind,text=text,client_event_id=event,created_at=1234)
 def test_status_rejects_unapproved_generation(self):
  self.stub.return_value=dict(enabled=True,conversation_id="different",revision=1)
  with self.assertRaises(ValueError):self.tool.status()
  self.stub.return_value=dict(enabled=True,conversation_id=ID,revision=1)
  self.assertEqual(self.tool.status()["conversation_id"],ID)
 def test_send_reuses_id_and_checks_exact_receipt(self):
  self.stub.return_value=dict(duplicate=False,message=self.receipt())
  self.assertEqual(self.tool.send("stable","hello")["message"]["seq"],1)
  self.tool.send("stable","hello")
  self.assertEqual(self.stub.call_args_list[-2],self.stub.call_args_list[-1])
  self.assertEqual(self.stub.call_args.args[2],"/mobile/chat-agent")
  self.stub.return_value=dict(duplicate=True,message=self.receipt(text="not sent"))
  with self.assertRaises(ValueError):self.tool.send("stable","hello")
 def test_call_request_needs_explicit_host_scope(self):
  with self.assertRaises(PermissionError):self.tool.request_call("stable")
  with self.assertRaises(PermissionError):self.tool._send("stable","call_request","")
  self.stub.assert_not_called()
  scoped=bind_chat(ID,TOKEN,allow_call_request=True)
  self.stub.return_value=dict(duplicate=False,message=self.receipt(kind="call_request",text=""))
  self.assertEqual(scoped.request_call("stable")["message"]["kind"],"call_request")
  self.assertEqual(self.stub.call_args.args[3]["text"],"")
 def test_read_validates_sequence_and_thread(self):
  good=self.receipt(actor="human")
  self.stub.return_value=dict(conversation_id=ID,items=[good],next_after=1,has_more=False)
  self.assertEqual(self.tool.read(0,20)["next_after"],1)
  self.stub.return_value["items"]=[dict(good,conversation_id="other")]
  with self.assertRaises(ValueError):self.tool.read(0,20)
  with self.assertRaises(ValueError):self.tool.read(0,51)
 def test_transport_failures_are_uncertain(self):
  self.stub.side_effect=SystemExit("stage rejected")
  with self.assertRaises(RuntimeError):self.tool.send("stable","hello")
if __name__=="__main__":unittest.main()
