# QuizApp

PDF 학습 자료, 링크, 텍스트를 바탕으로 퀴즈를 만들고 풀어 볼 수 있는 웹 애플리케이션입니다.
읽은 내용을 문제로 다시 확인하며 복습할 수 있도록 만들었습니다.

## 주요 기능

PDF 파일, 링크, 텍스트를 업로드하면 Gemini API가 내용을 분석해 문제를 생성합니다.
문제는 카테고리별로 관리할 수 있으며, 저장해 두었다가 다시 풀어 볼 수 있습니다.

## 실행 방법

Python 3와 Gemini API 키가 필요합니다. 필요한 패키지를 설치한 뒤
아래와 같이 환경 변수를 설정하고 실행합니다.

```bash
export GEMINI_API_KEY="발급받은_API_키"
export APP_PASSWORD="사용할_비밀번호"
python3 main.py
```


## 예시 이미지
<img width="432" height="294" alt="image" src="https://github.com/user-attachments/assets/47197e99-e99f-4283-99dd-3ceb64aee877" />


<img width="731" height="503" alt="image" src="https://github.com/user-attachments/assets/d599bae8-ac89-4f50-924e-01dae18f2c73" />
