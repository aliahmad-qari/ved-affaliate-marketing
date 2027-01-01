import React, { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, MessageCircle, Minus, RotateCcw, Send, Sparkles, Trash2, X } from 'lucide-react';
import { AssistantAction, AssistantReply, AssistantTrackingLink, sendAssistantMessage } from '../../services/aiAssistantApi.ts';
import { validateAssistantAction, validateAssistantTrackingLinks } from './assistantSafety.ts';
import './ved-ai-assistant.css';

type ChatMessage = {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  at: Date;
  actions?: AssistantAction[];
  trackingLinks?: AssistantTrackingLink[];
  failed?: boolean;
};

const WELCOME = "Welcome to VED Affiliate! I'm your AI support assistant. How can I help you today?";
const PUBLIC_SUGGESTIONS = ['How do I become a partner?', 'How does email OTP verification work?', 'How do campaign tracking links work?', 'How can I recover my password?'];
const PARTNER_SUGGESTIONS = ['Show my lead status summary', 'What is my available wallet balance?', 'Show my campaign tracking links', 'Show my active sub-team links'];

function newMessage(role: ChatMessage['role'], text: string, fields: Partial<ChatMessage> = {}): ChatMessage {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, role, text, at: new Date(), ...fields };
}

function timeLabel(date: Date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const VedAiAssistant: React.FC<{
  authenticatedPartner: boolean;
  partnerKey: string;
  openRequest?: number;
  onNavigate: (route: string) => void;
  onSessionExpired: () => void;
}> = ({ authenticatedPartner, partnerKey, openRequest = 0, onNavigate, onSessionExpired }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([newMessage('assistant', WELCOME)]);
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [typing, setTyping] = useState(false);
  const [copyState, setCopyState] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const identityRef = useRef(`${authenticatedPartner ? 'partner' : 'public'}:${partnerKey}`);
  const identity = `${authenticatedPartner ? 'partner' : 'public'}:${partnerKey}`;
  const suggestions = useMemo(() => authenticatedPartner ? PARTNER_SUGGESTIONS : PUBLIC_SUGGESTIONS, [authenticatedPartner]);

  // Chat stays only in component memory. Any auth/account transition cancels requests and clears it.
  identityRef.current = identity;
  useEffect(() => {
    requestRef.current?.abort();
    requestRef.current = null;
    setMessages([newMessage('assistant', WELCOME)]);
    setDraft(''); setTyping(false); setBusy(false); setCopyState(null);
    return () => requestRef.current?.abort();
  }, [identity]);

  useEffect(() => {
    if (open && !minimized) bottomRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [messages, typing, open, minimized]);

  useEffect(() => {
    if (openRequest > 0) {
      setOpen(true);
      setMinimized(false);
    }
  }, [openRequest]);

  const sendMessage = async (raw: string) => {
    const message = raw.trim();
    if (!message || busy) return;
    setDraft(''); setBusy(true); setTyping(true);
    setMessages(previous => [...previous, newMessage('user', message)]);
    const capturedIdentity = identityRef.current;
    const controller = new AbortController();
    requestRef.current?.abort(); requestRef.current = controller;
    try {
      // Only the current user question is sent. No transcript or private assistant response is sent.
      const reply: AssistantReply = await sendAssistantMessage(message, authenticatedPartner, controller.signal);
      if (controller.signal.aborted || identityRef.current !== capturedIdentity) return;
      const actions = (Array.isArray(reply.actions) ? reply.actions : []).map(validateAssistantAction).filter((item): item is AssistantAction => Boolean(item));
      const trackingLinks = validateAssistantTrackingLinks(reply.trackingLinks, window.location.origin, import.meta.env.DEV);
      setMessages(previous => [...previous, newMessage('assistant', reply.text.slice(0, 1600), { actions, trackingLinks })]);
    } catch (error: any) {
      if (controller.signal.aborted || identityRef.current !== capturedIdentity) return;
      if (error?.status === 401 && authenticatedPartner) {
        setMessages([newMessage('assistant', 'Your partner session has expired. Please sign in again to continue with private account questions.')]);
        onSessionExpired();
      } else {
        setMessages(previous => [...previous, newMessage('assistant', error?.message || 'The assistant is temporarily unavailable. Please try again.', { failed: true })]);
      }
    } finally {
      if (identityRef.current === capturedIdentity) { setTyping(false); setBusy(false); }
      if (requestRef.current === controller) requestRef.current = null;
    }
  };

  const submit = (event: FormEvent) => { event.preventDefault(); void sendMessage(draft); };
  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState(key); window.setTimeout(() => setCopyState(current => current === key ? null : current), 1800);
    } catch {
      setCopyState('copy-failed'); window.setTimeout(() => setCopyState(null), 2200);
    }
  };
  const clearConversation = () => {
    requestRef.current?.abort(); requestRef.current = null;
    setMessages([newMessage('assistant', WELCOME)]); setTyping(false); setBusy(false); setDraft('');
  };
  const close = () => { setOpen(false); setMinimized(false); };

  return <div className="ved-ai-root" aria-live="polite">
    {open && <section className={`ved-ai-panel${minimized ? ' ved-ai-panel-minimized' : ''}`} aria-label="VED AI Assistant chat" aria-modal="false" role="dialog">
      <header className="ved-ai-header">
        <span className="ved-ai-avatar" aria-hidden="true"><Sparkles size={18} /></span>
        <div className="ved-ai-heading"><strong>VED AI Assistant</strong><span>Partner &amp; Customer Support</span></div>
        <div className="ved-ai-header-actions">
          <button type="button" className="ved-ai-icon-button" aria-label="Clear conversation" title="Clear conversation" onClick={clearConversation}><Trash2 size={16} /></button>
          <button type="button" className="ved-ai-icon-button" aria-label={minimized ? 'Expand chat' : 'Minimize chat'} title={minimized ? 'Expand' : 'Minimize'} onClick={() => setMinimized(value => !value)}>{minimized ? <ExternalLink size={16} /> : <Minus size={16} />}</button>
          <button type="button" className="ved-ai-icon-button" aria-label="Close chat" title="Close" onClick={close}><X size={17} /></button>
        </div>
      </header>
      {!minimized && <>
        <div className="ved-ai-messages" role="log" aria-label="Conversation" aria-relevant="additions text">
          {messages.map(message => <article key={message.id} className={`ved-ai-message ved-ai-message-${message.role}`}>
            <div className="ved-ai-bubble">
              <p>{message.text}</p>
              {message.role === 'assistant' && message.actions?.length ? <div className="ved-ai-action-list">{message.actions.map(action => <button type="button" key={`${message.id}-${action.path}`} className="ved-ai-navigation" onClick={() => { onNavigate(action.path.replace(/^\//, '')); close(); }}>{action.label}<ExternalLink size={13} /></button>)}</div> : null}
              {message.role === 'assistant' && message.trackingLinks?.length ? <div className="ved-ai-link-list">{message.trackingLinks.map((link, index) => <div className="ved-ai-tracking-link" key={`${message.id}-${index}`}><span title={link.label}>{link.label}</span><code>{link.url}</code><button type="button" className="ved-ai-copy-link" onClick={() => void copy(link.url, `link-${message.id}-${index}`)}>{copyState === `link-${message.id}-${index}` ? <Check size={14} /> : <Copy size={14} />}{copyState === `link-${message.id}-${index}` ? 'Copied' : 'Copy link'}</button></div>)}</div> : null}
              <div className="ved-ai-message-meta"><time dateTime={message.at.toISOString()}>{timeLabel(message.at)}</time>{message.role === 'assistant' && <button type="button" aria-label="Copy response" title="Copy response" onClick={() => void copy(message.text, `response-${message.id}`)}>{copyState === `response-${message.id}` ? <Check size={13} /> : <Copy size={13} />}</button>}</div>
              {message.failed && <button type="button" className="ved-ai-retry" disabled={busy} onClick={() => void sendMessage(messages.filter(item => item.role === 'user').at(-1)?.text || '')}><RotateCcw size={13} />Try again</button>}
            </div>
          </article>)}
          {messages.length === 1 && !typing && <div className="ved-ai-suggestions" aria-label="Suggested questions">{suggestions.map(question => <button type="button" key={question} onClick={() => void sendMessage(question)}>{question}</button>)}</div>}
          {typing && <div className="ved-ai-typing" role="status" aria-label="VED AI Assistant is typing"><i /><i /><i /><span>Thinking…</span></div>}
          <div ref={bottomRef} />
        </div>
        {copyState === 'copy-failed' && <p className="ved-ai-copy-error" role="status">Could not copy. Select and copy the link manually.</p>}
        <form className="ved-ai-composer" onSubmit={submit}>
          <label className="ved-ai-sr-only" htmlFor="ved-ai-message">Ask VED AI Assistant</label>
          <textarea id="ved-ai-message" value={draft} onChange={event => setDraft(event.target.value)} maxLength={1200} rows={1} placeholder="Ask a support question…" disabled={busy} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendMessage(draft); } }} />
          <button type="submit" aria-label="Send message" title="Send" disabled={busy || !draft.trim()}><Send size={17} /></button>
        </form>
        <p className="ved-ai-disclaimer">Never share passwords, OTPs, payment details or private documents.</p>
      </>}
    </section>}
    {!open && <button type="button" className="ved-ai-launcher" aria-label="Open VED AI Assistant" title="Open VED AI Assistant" aria-expanded="false" onClick={() => setOpen(true)}><MessageCircle size={22} /><span>VED AI Assistant</span><span className="ved-floating-tooltip" role="tooltip">VED AI Assistant</span><i aria-hidden="true" /></button>}
  </div>;
};
