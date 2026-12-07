# AI assistant and doctor tools (Weeks 15-17)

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
| `GEMINI_FALLBACK_MODEL` | default `gemini-3.5-flash-lite`; used when the main model is overloaded or slow |
| `GEMINI_EMBED_MODEL` | default `gemini-embedding-001` (768 numbers) |

**Free tier = fake data only.** Google may use free-tier data to improve its products. Real patients only with a paid (billing-enabled) key on the paid production project, after the legal review.

Without a key everything still works: answers can be written and approved, and patients get the fixed acknowledgement. Entries saved before the key was set have no meaning-search vector; they are still found by word search, and get a vector the next time they are saved.

## Voice notes (Week 16)

1. The voice note is downloaded, its type checked from the bytes, and stored in the private `wa-media` bucket under the clinic's folder. Staff can play it in the inbox, with or without the AI.
2. AI on: Gemini writes it down (Urdu, Punjabi, English) and also in plain Urdu. The **fixed danger rules read both**; the AI's own danger flag is the second check. Then it follows the same path as a typed message.
3. Not understood, or any error: she is told, and the chat goes under **Needs doctor**.
4. In a chat staff took over, voice notes and photos are still checked for danger, but never answered.

**Voice replies are the doctor's own recordings**, never computer speech (Gemini's voices do not list Urdu). On the AI assistant page a doctor records the danger message, the "informing the doctor" message and any approved answer (up to 90 seconds). They are sent after the text reply, only when the patient used a voice note. Editing an answer switches its recording off: record it again.

## Report photos (Week 16)

- A printed lab or ultrasound report (photo or PDF) gets a reply listing what is printed, the lab's own range, what the tests look at, "please discuss this report with your doctor" and the disclaimer. It never says whether a result is good or bad, and it always stays under **Needs doctor**.
- A reply containing judging words (normal, theek, ٹھیک ...), a medicine or a diagnosis is never sent; the doctor is informed instead. The same for unreadable photos and anything that is not a report.
- **Fixed limits that always open a red alert** (`lib/ai/lab.ts`): Hb under 7 g/dL, BP 160/110 or above, platelets under 100,000, urine protein ++ or more, blood sugar 300 or above or under 50 mg/dL, bilirubin 15 mg/dL or above. **The clinic's gynecologist must confirm these limits before real patients.**

Limits: 10 MB per file; after 30 messages an hour from one number the AI is not asked (the danger rules still run on text).

## AI tools for doctors (Week 17)

Doctors and the Clinic Admin only, after the Clinic Admin turns them on (AI assistant page). Each use is in the audit log; 60 uses an hour per person.

| Tool | Where | What is kept |
|---|---|---|
| Speak the visit | Visit form | Fills empty fields only. The recording is not stored. A prescription the AI wrote cannot be saved until the doctor ticks "I have checked every medicine". |
| Read values | Any uploaded report | Nothing until the doctor compares the table with the report and saves. Saved values cannot be changed; read and save again to correct. |
| Visit summary | Patient page, new visit | Nothing. The patient's name, phone and CNIC are removed before the records are sent. |

## What goes to Google

Typed questions and summaries go without the patient's name or number. **Voice notes, photos, PDFs and dictations are sent as they are**, so they can contain a voice, a name or a CNIC. That needs the paid Gemini tier, patient consent and the legal review before real patients.

## Before real patients

- Every starter answer must be read, edited and approved by the clinic's gynecologist.
- At least a 4-week pilot under doctor supervision (Section 5).
- Check the "Needs doctor" list daily.
