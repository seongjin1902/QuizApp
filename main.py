from fastapi import FastAPI, UploadFile, File, HTTPException, Form
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
import PyPDF2
import json
import os
import re
import random
import httpx
from datetime import datetime
from google import genai
from typing import List

app = FastAPI()
app.mount("/static", StaticFiles(directory="static"), name="static")

GEMINI_API_KEY = os.environ["GEMINI_API_KEY"]
PASSWORD = os.environ["APP_PASSWORD"]
PASSWORD = "132457"
SAVED_FILE = "saved_questions/saved.json"
CATEGORIES_FILE = "categories/categories.json"
HISTORY_FILE = "saved_questions/history.json"

client = genai.Client(api_key=GEMINI_API_KEY)

for f, default in [(SAVED_FILE, []), (CATEGORIES_FILE, {}), (HISTORY_FILE, [])]:
    if not os.path.exists(f):
        with open(f, "w") as fp:
            json.dump(default, fp, ensure_ascii=False)


def extract_pdf_text(file_path):
    text = ""
    try:
        with open(file_path, "rb") as f:
            reader = PyPDF2.PdfReader(f)
            for page in reader.pages:
                text += page.extract_text() or ""
    except:
        pass
    return text


async def extract_url_text(url):
    try:
        headers = {"User-Agent": "Mozilla/5.0"}
        async with httpx.AsyncClient(timeout=10, follow_redirects=True) as c:
            res = await c.get(url, headers=headers)
            raw = res.text
        text = re.sub(r'<script[^>]*>.*?</script>', '', raw, flags=re.DOTALL)
        text = re.sub(r'<style[^>]*>.*?</style>', '', text, flags=re.DOTALL)
        text = re.sub(r'<[^>]+>', ' ', text)
        text = re.sub(r'\s+', ' ', text).strip()
        return text[:8000]
    except Exception as e:
        return f"URL 접근 실패: {str(e)}"


def load_categories():
    with open(CATEGORIES_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def save_categories(data):
    with open(CATEGORIES_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def load_history():
    with open(HISTORY_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


def save_history(data):
    with open(HISTORY_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


@app.get("/", response_class=HTMLResponse)
async def root():
    with open("templates/index.html", "r", encoding="utf-8") as f:
        return HTMLResponse(content=f.read())


@app.post("/verify-password")
async def verify_password(data: dict):
    if data.get("password") == PASSWORD:
        return {"success": True}
    raise HTTPException(status_code=401, detail="비밀번호가 틀렸습니다")


# ─── 카테고리 ───
@app.get("/categories")
async def get_categories():
    return load_categories()


@app.post("/categories")
async def create_category(data: dict):
    name = data.get("name", "").strip()
    parent = data.get("parent", None)
    if not name:
        raise HTTPException(status_code=400, detail="이름을 입력하세요")
    categories = load_categories()

    if parent:
        if parent not in categories:
            raise HTTPException(status_code=404, detail="상위 카테고리 없음")
        if "sub_categories" not in categories[parent]:
            categories[parent]["sub_categories"] = {}
        if name in categories[parent]["sub_categories"]:
            return {"success": False, "message": "이미 존재합니다"}
        categories[parent]["sub_categories"][name] = {
            "pdfs": [], "links": [], "texts": [],
            "created_at": datetime.now().isoformat()
        }
    else:
        if name in categories:
            return {"success": False, "message": "이미 존재하는 카테고리입니다"}
        categories[name] = {
            "pdfs": [], "links": [], "texts": [],
            "sub_categories": {},
            "created_at": datetime.now().isoformat()
        }
    save_categories(categories)
    return {"success": True}


@app.delete("/categories/{name}")
async def delete_category(name: str):
    categories = load_categories()
    if name in categories:
        del categories[name]
        save_categories(categories)
    return {"success": True}


@app.delete("/categories/{parent}/sub/{name}")
async def delete_sub_category(parent: str, name: str):
    categories = load_categories()
    if parent in categories and name in categories[parent].get("sub_categories", {}):
        del categories[parent]["sub_categories"][name]
        save_categories(categories)
    return {"success": True}


# ─── 세부 카테고리 합치기 ───
@app.post("/categories/{parent}/merge")
async def merge_sub_categories(parent: str, data: dict):
    sources = data.get("sources", [])
    target = data.get("target", "").strip()
    if not target or not sources:
        raise HTTPException(status_code=400, detail="대상과 소스를 입력하세요")
    categories = load_categories()
    if parent not in categories:
        raise HTTPException(status_code=404, detail="카테고리 없음")

    subs = categories[parent].get("sub_categories", {})
    if target not in subs:
        subs[target] = {"pdfs": [], "links": [], "texts": [],
                        "created_at": datetime.now().isoformat()}

    for src in sources:
        if src in subs and src != target:
            subs[target]["pdfs"] += subs[src].get("pdfs", [])
            subs[target]["links"] += subs[src].get("links", [])
            subs[target]["texts"] += subs[src].get("texts", [])
            del subs[src]

    categories[parent]["sub_categories"] = subs
    save_categories(categories)
    return {"success": True}


def get_target(categories, category, sub):
    if sub:
        return categories[category]["sub_categories"].get(sub, categories[category])
    return categories[category]


# ─── PDF ───
@app.post("/upload-pdfs")
async def upload_pdfs(
    category: str = Form(...),
    sub_category: str = Form(None),
    files: List[UploadFile] = File(...)
):
    categories = load_categories()
    if category not in categories:
        raise HTTPException(status_code=404, detail="카테고리 없음")

    target = get_target(categories, category, sub_category)

    uploaded = []
    for file in files:
        safe_name = f"{category}_{sub_category or ''}_{file.filename}"
        file_path = f"uploads/{safe_name}"
        with open(file_path, "wb") as f:
            f.write(await file.read())
        existing = [p["filename"] for p in target["pdfs"]]
        if file.filename not in existing:
            target["pdfs"].append({
                "filename": file.filename,
                "path": file_path,
                "uploaded_at": datetime.now().isoformat()
            })
            uploaded.append(file.filename)

    save_categories(categories)
    return {"success": True, "uploaded": uploaded}


@app.delete("/categories/{category}/pdfs/{filename}")
async def delete_pdf(category: str, filename: str, sub: str = None):
    categories = load_categories()
    if category in categories:
        target = get_target(categories, category, sub)
        target["pdfs"] = [p for p in target["pdfs"] if p["filename"] != filename]
        save_categories(categories)
    return {"success": True}


# ─── 링크 ───
@app.post("/categories/{category}/links")
async def add_link(category: str, data: dict):
    url = data.get("url", "").strip()
    sub = data.get("sub", None)
    if not url:
        raise HTTPException(status_code=400, detail="URL을 입력하세요")
    categories = load_categories()
    if category not in categories:
        raise HTTPException(status_code=404, detail="카테고리 없음")

    target = get_target(categories, category, sub)
    if "links" not in target:
        target["links"] = []

    existing = [l["url"] for l in target["links"]]
    if url in existing:
        return {"success": False, "message": "이미 추가된 링크입니다"}

    text = await extract_url_text(url)
    target["links"].append({"url": url, "text": text,
                            "added_at": datetime.now().isoformat()})
    save_categories(categories)
    return {"success": True}


@app.put("/categories/{category}/links/{index}")
async def update_link(category: str, index: int, data: dict):
    categories = load_categories()
    sub = data.get("sub", None)
    new_url = data.get("url", "").strip()
    if category not in categories:
        raise HTTPException(status_code=404, detail="카테고리 없음")
    target = get_target(categories, category, sub)
    links = target.get("links", [])
    if 0 <= index < len(links):
        text = await extract_url_text(new_url)
        links[index]["url"] = new_url
        links[index]["text"] = text
        save_categories(categories)
    return {"success": True}


@app.delete("/categories/{category}/links/{index}")
async def delete_link(category: str, index: int, sub: str = None):
    categories = load_categories()
    if category in categories:
        target = get_target(categories, category, sub)
        if 0 <= index < len(target.get("links", [])):
            target["links"].pop(index)
            save_categories(categories)
    return {"success": True}


# ─── 텍스트 ───
@app.post("/categories/{category}/texts")
async def add_text(category: str, data: dict):
    title = data.get("title", "").strip()
    content = data.get("content", "").strip()
    sub = data.get("sub", None)
    if not content:
        raise HTTPException(status_code=400, detail="내용을 입력하세요")
    categories = load_categories()
    if category not in categories:
        raise HTTPException(status_code=404, detail="카테고리 없음")
    target = get_target(categories, category, sub)
    if "texts" not in target:
        target["texts"] = []
    target["texts"].append({
        "title": title or f"텍스트 {len(target['texts']) + 1}",
        "content": content,
        "added_at": datetime.now().isoformat()
    })
    save_categories(categories)
    return {"success": True}


@app.put("/categories/{category}/texts/{index}")
async def update_text(category: str, index: int, data: dict):
    categories = load_categories()
    sub = data.get("sub", None)
    if category not in categories:
        raise HTTPException(status_code=404, detail="카테고리 없음")
    target = get_target(categories, category, sub)
    texts = target.get("texts", [])
    if 0 <= index < len(texts):
        texts[index]["title"] = data.get("title", texts[index]["title"])
        texts[index]["content"] = data.get("content", texts[index]["content"])
        save_categories(categories)
    return {"success": True}


@app.delete("/categories/{category}/texts/{index}")
async def delete_text(category: str, index: int, sub: str = None):
    categories = load_categories()
    if category in categories:
        target = get_target(categories, category, sub)
        if 0 <= index < len(target.get("texts", [])):
            target["texts"].pop(index)
            save_categories(categories)
    return {"success": True}


# ─── 전체 텍스트 합치기 ───
def collect_text(target):
    combined = ""
    for pdf in target.get("pdfs", []):
        combined += extract_pdf_text(pdf["path"]) + "\n"
    for link in target.get("links", []):
        combined += link.get("text", "") + "\n"
    for text in target.get("texts", []):
        combined += text.get("content", "") + "\n"
    return combined


@app.get("/categories/{name}/text")
async def get_category_text(name: str, sub: str = None):
    categories = load_categories()
    if name not in categories:
        raise HTTPException(status_code=404, detail="카테고리 없음")
    cat = categories[name]

    if sub and sub in cat.get("sub_categories", {}):
        combined = collect_text(cat["sub_categories"][sub])
    else:
        combined = collect_text(cat)
        for sub_cat in cat.get("sub_categories", {}).values():
            combined += collect_text(sub_cat)

    return {"text": combined[:10000]}


# ─── 객관식 보기 섞기 (정답 위치 편향 제거) ───
def shuffle_choices(q):
    if q.get("type") != "multiple_choice" or not q.get("choices"):
        return q

    circled = "①②③④⑤"

    def strip_num(s):
        return re.sub(r'^\s*[①②③④⑤1-5][\.\)]?\s*', '', str(s)).strip()

    original = [strip_num(c) for c in q["choices"]]
    raw_answer = str(q.get("answer", "")).strip()
    answer_text = strip_num(raw_answer)

    # 정답이 번호만 적혀 있는 경우를 실제 보기 내용으로 변환
    if raw_answer and raw_answer[0] in circled and len(raw_answer) <= 3:
        idx = circled.index(raw_answer[0])
        if idx < len(original):
            answer_text = original[idx]
    elif raw_answer.isdigit() and 1 <= int(raw_answer) <= len(original):
        answer_text = original[int(raw_answer) - 1]

    random.shuffle(original)
    marks = ["①", "②", "③", "④", "⑤"]
    q["choices"] = [f"{marks[i]} {c}" for i, c in enumerate(original)]

    for i, c in enumerate(original):
        if c == answer_text:
            q["answer"] = q["choices"][i]
            break
    return q


# ─── 문제 생성 ───
@app.post("/generate-question")
async def generate_question(data: dict):
    pdf_text = data.get("pdf_text", "")
    asked = data.get("asked_questions", [])
    asked_str = "\n".join([f"- {q}" for q in asked[-20:]]) if asked else "없음"

    prompt = f"""아래 내용으로 문제 1개 JSON 생성.

내용:{pdf_text[:1500]}

출제금지(중복불가):{asked_str}

규칙:
- 위 출제금지 목록과 유사한 문제 절대 금지
- JSON만 출력(마크다운없이)
- 피드백에 구체적 내용 언급 금지
- 객관식 보기는 번호 없이 내용만 쓰고, answer에는 정답 보기의 내용을 그대로 적을 것

{{"type":"multiple_choice","question":"문제","choices":["보기1","보기2","보기3","보기4"],"answer":"정답","hint":"힌트","explanation":"해설","language":null}}

type: multiple_choice/short_answer/coding
choices: 객관식만 배열 나머지 null
language: 코딩만 언어명 나머지 null"""

    response = client.models.generate_content(
        model="gemini-3.5-flash-lite",
        contents=prompt,
        config={"temperature": 0.7, "max_output_tokens": 400}
    )
    raw = response.text.strip().replace("```json", "").replace("```", "").strip()
    start = raw.find("{")
    end = raw.rfind("}") + 1
    q = json.loads(raw[start:end])

    # 객관식 보기 섞기
    q = shuffle_choices(q)

    # 히스토리 저장
    history = load_history()
    history.append({
        "question": q["question"],
        "type": q["type"],
        "answer": q["answer"],
        "asked_at": datetime.now().isoformat(),
        "category": data.get("category", "")
    })
    save_history(history)
    return q


# ─── 답안 채점 ───
@app.post("/check-answer")
async def check_answer(data: dict):
    question = data.get("question", "")
    correct_answer = data.get("correct_answer", "")
    user_answer = data.get("user_answer", "")
    q_type = data.get("type", "multiple_choice")

    if q_type == "multiple_choice":
        return {"correct": user_answer.strip() == correct_answer.strip(), "feedback": ""}

    prompt = f"""채점 기준:
- 의미가 같으면 정답
- 코딩: 로직이 맞으면 정답 (변수명/공백 무시)
- 서술형: 핵심 개념 포함시 정답

문제: {question}
모범답안: {correct_answer}
제출답안: {user_answer}

JSON만 출력:
{{"correct":true}}"""

    response = client.models.generate_content(
        model="gemini-3.5-flash-lite",
        contents=prompt,
        config={"temperature": 0.1, "max_output_tokens": 100}
    )
    raw = response.text.strip().replace("```json", "").replace("```", "").strip()
    start = raw.find("{")
    end = raw.rfind("}") + 1
    result = json.loads(raw[start:end])
    result["feedback"] = "✅ 정답입니다!" if result["correct"] else "❌ 틀렸습니다."
    return result


# ─── 문제 보관 ───
@app.post("/save-question")
async def save_question(data: dict):
    with open(SAVED_FILE, "r", encoding="utf-8") as f:
        saved = json.load(f)
    for q in saved:
        if q.get("question") == data.get("question"):
            return {"success": False}
    data["saved_at"] = datetime.now().isoformat()
    saved.append(data)
    with open(SAVED_FILE, "w", encoding="utf-8") as f:
        json.dump(saved, f, ensure_ascii=False, indent=2)
    return {"success": True}


@app.get("/saved-questions")
async def get_saved_questions():
    with open(SAVED_FILE, "r", encoding="utf-8") as f:
        return json.load(f)


@app.delete("/saved-questions/{index}")
async def delete_saved(index: int):
    with open(SAVED_FILE, "r", encoding="utf-8") as f:
        saved = json.load(f)
    if 0 <= index < len(saved):
        saved.pop(index)
        with open(SAVED_FILE, "w", encoding="utf-8") as f:
            json.dump(saved, f, ensure_ascii=False, indent=2)
    return {"success": True}


# ─── 히스토리 ───
@app.get("/history")
async def get_history():
    return load_history()


@app.delete("/history")
async def clear_history():
    save_history([])
    return {"success": True}
