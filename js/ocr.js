let ocrWorker = null;

async function initOCR() {
  if (ocrWorker) return;
  ocrWorker = await Tesseract.createWorker('jpn+eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') {
        updateOCRProgress(Math.round(m.progress * 100));
      }
    }
  });
}

function updateOCRProgress(pct) {
  const bar = document.getElementById('ocr-progress-bar');
  const txt = document.getElementById('ocr-progress-text');
  if (bar) bar.style.width = pct + '%';
  if (txt) txt.textContent = `認識中... ${pct}%`;
}

async function recognizeReceipt(imageData) {
  await initOCR();
  const result = await ocrWorker.recognize(imageData);
  return result.data.text;
}

function parseReceiptText(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
  const items = [];
  let storeName = '';
  let total = 0;

  // 店名を先頭数行から推定
  for (let i = 0; i < Math.min(5, lines.length); i++) {
    if (lines[i].length > 2 && !/\d{4,}/.test(lines[i])) {
      storeName = lines[i];
      break;
    }
  }

  // 合計・小計を検出
  const totalPatterns = [/合計[^\d]*(\d[\d,]+)/, /お買い上げ合計[^\d]*(\d[\d,]+)/, /小計[^\d]*(\d[\d,]+)/, /TOTAL[^\d]*(\d[\d,]+)/i];
  for (const line of lines) {
    for (const pat of totalPatterns) {
      const m = line.match(pat);
      if (m) {
        total = parseInt(m[1].replace(/,/g, ''), 10);
        break;
      }
    }
  }

  // 商品行の抽出
  // パターン: 商品名 ... 金額 または 商品名 金額
  const itemPat = /^(.+?)\s+[¥￥]?\s*(\d[\d,]{1,6})\s*$/;
  const skipPat = /^(合計|小計|内税|外税|税|お釣り|おつり|お預り|預り|ポイント|割引|値引|クーポン|TOTAL|TAX|CHANGE|CASH|CARD|CREDIT|〒|\d{4}[-\/]\d{1,2}[-\/]\d{1,2}|TEL|FAX)/i;

  for (const line of lines) {
    if (skipPat.test(line)) continue;
    const m = line.match(itemPat);
    if (m) {
      const name = m[1].replace(/[¥￥*＊×\s]+$/, '').trim();
      const amount = parseInt(m[2].replace(/,/g, ''), 10);
      if (name.length >= 1 && amount > 0 && amount < 100000) {
        items.push({
          name: name,
          amount: amount,
          category: classifyItem(name),
          quantity: 1
        });
      }
    }
  }

  return { storeName, total, items };
}

function resizeImage(file, maxWidth = 1200) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, maxWidth / img.width);
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.9);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}
