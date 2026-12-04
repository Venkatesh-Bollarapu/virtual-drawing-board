# 🎬 AutoStream AI Sales Agent

A production-quality conversational AI agent for AutoStream — an AI-powered video editing SaaS. Built with Python + Anthropic Claude (Haiku), featuring intent detection, RAG retrieval, multi-turn memory, and automated lead capture.

---

## ⚡ Setup Instructions

### 1. Clone / download the project
```bash
cd autostream_agent
```

### 2. Create a virtual environment (recommended)
```bash
python -m venv venv
source venv/bin/activate        # macOS/Linux
venv\Scripts\activate           # Windows
```

### 3. Install dependencies
```bash
pip install -r requirements.txt
```

### 4. Set your Anthropic API key
```bash
export ANTHROPIC_API_KEY="sk-ant-..."   # macOS/Linux
set ANTHROPIC_API_KEY=sk-ant-...        # Windows CMD
```

### 5. Run the agent
```bash
python main.py
```

That's it. No database, no Docker, no cloud setup required.

---

## 🏗️ Architecture Explanation (~250 words)

### Why this framework?

Rather than adding LangGraph or LangChain as heavy dependencies, this agent implements the **same state-machine pattern** LangGraph uses — but natively in Python with zero framework overhead. The result is a cleaner, faster-starting, more readable codebase with a single dependency (`anthropic`). Every module maps 1:1 to a LangGraph node concept.

### Module Breakdown

| Module | Role |
|---|---|
| **Intent Detection** | Hybrid: rule-based fast path for greetings/high-intent phrases; LLM fallback (Claude Haiku) for ambiguous inputs |
| **RAG Retrieval** | Keyword-scoring over a local `knowledge_base.json`. Each document has a `keywords` list; query terms are matched and top-2 docs are injected into the LLM prompt |
| **Memory / State** | A plain Python `dict` (`state`) persists across all turns — holding conversation history, detected intent, collected lead fields, and a `lead_captured` flag. Passed by reference through every agent function |
| **Tool Execution** | `mock_lead_capture()` is guarded by a strict condition check in `maybe_fire_lead_tool()` — fires **only** when intent is `high_intent` AND all 3 fields (name, email, platform) are present AND hasn't fired before |
| **Agent Loop** | `run_agent_turn()` orchestrates all modules in sequence each turn, producing a response and returning updated state |

### How Memory Works

There is **no external DB**. All state lives in a single `dict` for the session lifetime. `conversation_history` is passed directly to the Claude API each turn, giving the model full context. Lead fields are extracted incrementally — one per turn — using regex + heuristics, then stored in `state["lead_info"]`.

---

## 📱 WhatsApp Integration Answer

### How it works: Webhooks + Backend Bridge

```
WhatsApp User
     │
     │  (sends message)
     ▼
WhatsApp Business API (Meta)
     │
     │  POST webhook to your server
     ▼
FastAPI / Flask Backend  ─────────────────────────────┐
     │                                                 │
     │  1. Parse incoming JSON payload                 │
     │  2. Extract sender phone + message text         │
     │  3. Load or create session state for that phone │
     │  4. Call run_agent_turn(message, state, ...)    │
     │  5. Get agent response                          │
     │  6. Send response via WhatsApp API              │
     └─────────────────────────────────────────────────┘
```

### Step-by-step integration:

**1. Register a webhook** with Meta's WhatsApp Business API pointing to your server URL (e.g., `https://yourdomain.com/webhook`).

**2. Receive messages** — Meta POSTs a JSON payload containing the sender's phone number and message body to your endpoint.

**3. Session management** — Use a `dict` keyed by phone number to store per-user `state` objects (or Redis for production). This gives each WhatsApp user their own persistent conversation memory.

**4. Run the agent** — Pass the extracted message + that user's state into `run_agent_turn()`. Get back the response string.

**5. Reply** — Use the WhatsApp API's `messages` endpoint to send the agent's response back to the user's phone number.

**6. Webhook verification** — Meta requires your endpoint to respond to a `GET` verification challenge with a token before it starts sending `POST` events.

### Minimal FastAPI example:
```python
from fastapi import FastAPI, Request
from main import run_agent_turn, create_initial_state, load_knowledge_base
from anthropic import Anthropic

app = FastAPI()
sessions = {}  # phone_number → state
kb = load_knowledge_base()
client = Anthropic()

@app.post("/webhook")
async def whatsapp_webhook(request: Request):
    body = await request.json()
    phone = body["entry"][0]["changes"][0]["value"]["messages"][0]["from"]
    text  = body["entry"][0]["changes"][0]["value"]["messages"][0]["text"]["body"]

    if phone not in sessions:
        sessions[phone] = create_initial_state()

    response, sessions[phone] = run_agent_turn(text, sessions[phone], kb, client)
    # send `response` back via WhatsApp API here
    return {"status": "ok"}
```

---

## 🎬 Demo Script (for video recording)

https://drive.google.com/file/d/15S6geuOruIIPuAvZWYyTy8lFqxLs8dEO/view?usp=drive_link

---

**Turn 1 — Greeting**
> **You:** Hey there!

*Expected response:* "Hi! I'm Aria from AutoStream 👋 I'd love to help you create stunning videos with AI. Are you looking to learn about our plans, or do you have a specific question?"

---

**Turn 2 — Product Query (triggers RAG)**
> **You:** What plans do you offer? What's the difference?

*Expected response:* Explains Basic ($29/mo, 10 videos, 720p) vs Pro ($79/mo, unlimited, 4K, AI captions, 24/7 support). Sourced from knowledge base.

---

**Turn 3 — Policy Query (triggers RAG)**
> **You:** What's your refund policy?

*Expected response:* Explains 7-day refund window. Email support@autostream.ai with order ID.

---

**Turn 4 — High Intent signal (triggers lead collection mode)**
> **You:** The Pro plan sounds great. I want to sign up!

*Expected response:* "Awesome! I'd love to get you set up on Pro 🎉 Could I start with your name?"

*(Logs will show: `Intent (rule-based): high_intent`, `collecting_lead = True`)*

---

**Turn 5 — Provide name**
> **You:** Sarah Johnson

*Expected response:* "Nice to meet you, Sarah! What's the best email address for your account?"

---

**Turn 6 — Provide email**
> **You:** sarah.johnson@gmail.com

*Expected response:* "Perfect! And which platform are you primarily creating content for — YouTube, TikTok, Instagram, LinkedIn?"

---

**Turn 7 — Provide platform (fires lead tool)**
> **You:** I'm mainly on YouTube

*Expected response:* "You're all set, Sarah! 🎬 Our team will reach out to sarah.johnson@gmail.com shortly to get your Pro account activated..."

*(Console shows the `LEAD CAPTURED SUCCESSFULLY` block with all 3 fields)*

---

**Turn 8 — Follow-up (memory test)**
> **You:** Will I get the 4K exports right away?

*Expected response:* Answers yes, confirms it's part of Pro — agent remembers the full context.

---

## 📁 Project Structure

```
autostream_agent/
├── main.py              # Full agent: all modules + CLI loop
├── knowledge_base.json  # RAG document store (local JSON)
├── requirements.txt     # Single dependency: anthropic
└── README.md            # This file
```

---

## 🔑 Key Design Decisions

- **No LangChain/LangGraph dependency** — same patterns, zero framework weight. Easier to deploy, easier to read.
- **Claude Haiku** — fastest and most cost-effective model for classification + chat.
- **Keyword RAG over vector DB** — sufficient for a small, curated knowledge base; no embedding model needed; instant startup.
- **Incremental field extraction** — regex + heuristics extract lead info turn-by-turn, reducing user friction vs. a single form-like prompt.
- **Tool guard** — `maybe_fire_lead_tool()` is a pure function with explicit precondition checks, making it impossible to accidentally fire early.
