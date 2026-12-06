# GCERT PDF-to-RAG Pipeline Specification (Phase-3 Handoff)

> **Purpose:** This spec gives a new conversation complete context so `5-in-1 Bot` development can continue separately while the **PC Python RAG Builder** is built in parallel.

## 1. Target Repository & Integration Points
- **Repo Root:** `E:\Smart-School-Unified-Bot`
- **Existing GCERT Catalog:** `E:\Smart-School-Unified-Bot\config\gcert_lo.json`
- **Target Consumer UI:** `E:\Smart-School-Unified-Bot\teacher_studio\index.html`
- **Target Output Folder:** `E:\Smart-School-Unified-Bot\rag_bank\` (e.g., `std6_maths_rag.json`, `std7_science_rag.json`, `std8_maths_rag.json`)

## 2. Goals & Requirements
1. **Input Sources (Auto Website Crawler + Drive/Local):**
   - **Primary Textbook Portal:** `https://gsstb.gujarat.gov.in/Home/gsstb/Std1to8`
   - **Strict Language/Medium Filter:** Crawl and download **ONLY Gujarati Medium** textbooks for Standards 1 to 8 (exclude English, Hindi, Marathi, Urdu, and other mediums).
   - Also support Google Drive PDF links / shared folders or local `E:\GCERT_PDFs\` files, organizing downloads cleanly into `E:\GCERT_PDFs\Gujarati_Medium\Std_<N>\`.
   - **Resume & Deduplication:** Skip already downloaded/processed PDFs (`state.json` / file hash) so large batches can pause/resume cleanly.
2. **1-Click PC Desktop Automation (`tools/rag_builder.py` + `run_rag.bat`):**
   - Download PDFs automatically (`gdown` / `requests`).
   - Extract text at high speed with `PyMuPDF (fitz)` page-by-page.
   - **Gujarati Font/Scan Fallback:** If a page has broken Gujarati legacy fonts or scanned images, automatically use **Gemini Flash Free API** (or Gujarati OCR) to convert to clean UTF-8 Unicode Gujarati.
   - Split into **500–800 word chunks** mapped with `std`, `subject`, `chapter`, `page`, `loCode` (from `config/gcert_lo.json`), and `keywords`.
3. **Output Chunk JSON Schema (`rag_bank/<std>_<subject>_rag.json`):**
   ```json
   [
     {
       "id": "GCERT_STD7_SCI_CH4_P36",
       "std": "7",
       "subject": "Science",
       "chapter": 4,
       "page": 36,
       "loCode": "SCI-07-04",
       "keywords": ["ઉષ્મા", "થર્મોમીટર"],
       "text": "Clean UTF-8 Gujarati textbook chunk..."
     }
   ]
   ```
4. **Teacher Studio Integration (`teacher_studio/index.html`):**
   - Fetch matching `rag_bank/*.json` chunks for the selected `(std, subject, chapter)` BEFORE calling Gemini API.
   - Ground Lesson Plans & CET/NMMS Quizzes strictly in retrieved textbook chunks + show textbook page reference (`Pg 36`).
5. **Automation & Delivery:**
   - Script/batch file runs cleanly on Windows with minimal user steps, updates `rag_bank/`, and commits/pushes to GitHub `main`.
