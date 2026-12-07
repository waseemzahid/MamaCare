# AI assistant v1 (Week 15)

The WhatsApp assistant answers patients' general questions **only from answers a doctor of that clinic has approved** (Design Document Section 5). Everything runs per clinic: its own knowledge base, its own chats.

## Order for every incoming message

1. **Danger rules first** (`lib/danger.ts`, no AI). A danger sign opens an alert and sends the hospital reply, as in Week 14. The AI is not asked.
2. **AI, only if** the server has the AI switched on, the Clinic Admin turned the assistant on, and staff have not taken over this chat.
   - It gets the clinic's best-matching **approved** entries (meaning search with pgvector plus word search), the pregnancy week if known, and the message. It never gets the patient's name or number.
   - **Layer 2 danger check:** if the AI thinks it is a danger sign, a red alert opens (source "ai") and the hospital reply goes out.
   - **Answer found:** a short reply in her language, plus the line "This is not medical advice from your doctor." The chat shows which approved answer it came from.
   - **Not sure / not in the knowledge base:** "I am informing the doctor". The chat is marked **Needs doctor** in the WhatsApp inbox.
3. Without the AI: the fixed acknowledgement, as before.

Safety nets in code (`lib/ai/assistant.ts`): a reply that names a medicine, dose or diagnosis is never sent (it goes to the doctor instead), and so is a reply that cites an entry it was not given, a reply that is too long, or any AI error.

## For the clinic

- **AI assistant** page (Clinic Admin and doctors): add answers in Urdu and/or English. "Add 10 starter answers" adds general, cautious answers **as drafts**.
- **Only a doctor can approve.** The database stamps who approved and when. If anyone other than a doctor edits an approved answer, it goes back to drafts.
- **Retire** an answer to stop using it (answers are never deleted, so past replies stay traceable).
- Only the **Clinic Admin** turns the assistant on or off, and only once at least one answer is approved.
- **WhatsApp** page: "Needs doctor" filter, and **Take over** / **Hand back to AI** per chat. Any staff reply also takes over that chat automatically.

## Switch it on (server)

| Setting | Value |
|---|---|
| `AI_ASSISTANT_ENABLED` | `true` |
| `GEMINI_API_KEY` | from Google AI Studio (aistudio.google.com → Get API key) |
| `GEMINI_MODEL` | default `gemini-3.8-flash` (needs a Gemini 3 or newer model) |
| `GEMINI_EMBED_MODEL` | default `gemini-embedding-001` (768 numbers) |

**Free tier = fake data only.** Google may use free-tier data to improve its products. Real patients only with a paid (billing-enabled) key on the paid production project, after the legal review.

Without a key everything still works: answers can be written and approved, and patients get the fixed acknowledgement. Entries saved before the key was set have no meaning-search vector; they are still found by word search, and get a vector the next time they are saved.

## Before real patients

- Every starter answer must be read, edited and approved by the clinic's gynecologist.
- At least a 4-week pilot under doctor supervision (Section 5).
- Check the "Needs doctor" list daily.
