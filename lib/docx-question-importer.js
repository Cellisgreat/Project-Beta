import JSZip from "jszip";

const WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const DRAWING_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";

const MIME_BY_EXTENSION = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp",
  svg: "image/svg+xml",
  tif: "image/tiff",
  tiff: "image/tiff",
};

function parseXml(xml, description) {
  const parsed = new DOMParser().parseFromString(xml, "application/xml");
  if (parsed.getElementsByTagName("parsererror").length) {
    throw new Error(`The ${description} in this Word file is invalid.`);
  }
  return parsed;
}

function normalizeRelationshipTarget(target) {
  const decoded = decodeURIComponent(target.replace(/\\/g, "/"));
  const initial = decoded.startsWith("/")
    ? decoded.slice(1)
    : decoded.startsWith("word/")
      ? decoded
      : `word/${decoded}`;
  const parts = [];
  for (const part of initial.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/");
}

function readParagraphText(paragraph) {
  function visit(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    if (node.namespaceURI === WORD_NS) {
      if (node.localName === "t") return node.textContent || "";
      if (node.localName === "tab") return "\t";
      if (node.localName === "br" || node.localName === "cr") return "\n";
    }
    let output = "";
    for (const child of node.childNodes) output += visit(child);
    return output;
  }
  return visit(paragraph);
}

function getRelationshipMap(relsXml) {
  const map = new Map();
  if (!relsXml) return map;
  const rels = parseXml(relsXml, "image relationship list");
  for (const relationship of rels.getElementsByTagNameNS(
    PACKAGE_REL_NS,
    "Relationship",
  )) {
    if (relationship.getAttribute("TargetMode") === "External") continue;
    const id = relationship.getAttribute("Id");
    const target = relationship.getAttribute("Target");
    if (id && target) map.set(id, normalizeRelationshipTarget(target));
  }
  return map;
}

function getParagraphImageIds(paragraph) {
  const drawingImages = Array.from(
    paragraph.getElementsByTagNameNS(DRAWING_NS, "blip"),
  ).map((blip) => blip.getAttributeNS(REL_NS, "embed"));
  const legacyImages = Array.from(
    paragraph.getElementsByTagNameNS("urn:schemas-microsoft-com:vml", "imagedata"),
  ).map((image) => image.getAttributeNS(REL_NS, "id"));
  return [...drawingImages, ...legacyImages].filter(Boolean);
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not preview an image in the Word file."));
    reader.readAsDataURL(blob);
  });
}

async function readParagraphs(zip) {
  const documentFile = zip.file("word/document.xml");
  if (!documentFile) {
    throw new Error("This file does not contain a Word document body. Upload a .docx file.");
  }

  const documentXml = await documentFile.async("string");
  const document = parseXml(documentXml, "Word document");
  const body = document.getElementsByTagNameNS(WORD_NS, "body")[0];
  if (!body) throw new Error("Could not find the document body in this Word file.");

  const relationshipsFile = zip.file("word/_rels/document.xml.rels");
  const relationshipsXml = relationshipsFile
    ? await relationshipsFile.async("string")
    : null;
  const relationships = getRelationshipMap(relationshipsXml);
  const paragraphs = Array.from(body.getElementsByTagNameNS(WORD_NS, "p"));

  return Promise.all(
    paragraphs.map(async (paragraph) => {
      const text = readParagraphText(paragraph);
      const imageIds = getParagraphImageIds(paragraph);
      const images = [];

      for (const imageId of imageIds) {
        const path = relationships.get(imageId);
        if (!path) {
          throw new Error(`The Word file refers to an image (${imageId}) that could not be found.`);
        }
        const imageEntry = zip.file(path);
        if (!imageEntry) {
          throw new Error(`An embedded image (${path}) is missing from the Word file.`);
        }
        const blob = await imageEntry.async("blob");
        const extension = path.split(".").pop().toLowerCase();
        const type = MIME_BY_EXTENSION[extension] || blob.type || "application/octet-stream";
        if (!type.startsWith("image/")) {
          throw new Error(`The embedded file ${path} is not a supported image.`);
        }
        const filename = path.split("/").pop() || `question-image.${extension}`;
        const file = new File([blob], filename, { type });
        images.push({ file, preview: await blobToDataUrl(file) });
      }

      const splitLines = text.split(/\r?\n/);
      return splitLines.map((line, index) => ({
        text: line.trim(),
        images: index === 0 ? images : [],
      }));
    }),
  ).then((groups) => groups.flat());
}

/**
 * Read a .docx test where each value is on its own Word paragraph/new line:
 * question, optional embedded question image, four options, Answer, answer number.
 * The answer number is 1-4 in the document and becomes a zero-based index in `correct`.
 */
export async function parseDocxQuestions(file) {
  if (!file || !/\.docx$/i.test(file.name || "")) {
    throw new Error("Choose a Microsoft Word .docx file.");
  }

  const zip = await JSZip.loadAsync(file);
  const lines = await readParagraphs(zip);
  const questions = [];
  let position = 0;

  function skipEmptyLines() {
    while (
      position < lines.length &&
      !lines[position].text &&
      lines[position].images.length === 0
    ) {
      position += 1;
    }
  }

  function nextTextLine(description, questionNumber) {
    skipEmptyLines();
    const line = lines[position];
    if (!line) {
      throw new Error(`Question ${questionNumber}: expected ${description}, but the document ended.`);
    }
    if (!line.text) {
      throw new Error(`Question ${questionNumber}: an image is in the wrong position. Put it with the question, before the four options.`);
    }
    position += 1;
    return line;
  }

  while (position < lines.length) {
    skipEmptyLines();
    if (position >= lines.length) break;

    const questionNumber = questions.length + 1;
    const promptLine = nextTextLine("the question text", questionNumber);
    const prompt = promptLine.text;
    const questionImages = [...promptLine.images];

    // Word may place the image in its own paragraph immediately after the prompt.
    while (position < lines.length) {
      while (
        position < lines.length &&
        !lines[position].text &&
        lines[position].images.length === 0
      ) {
        position += 1;
      }
      if (
        position >= lines.length ||
        lines[position].text ||
        lines[position].images.length === 0
      ) {
        break;
      }
      questionImages.push(...lines[position].images);
      position += 1;
    }

    if (questionImages.length > 1) {
      throw new Error(`Question ${questionNumber}: only one embedded image per question is supported.`);
    }

    const options = [];
    for (let optionIndex = 0; optionIndex < 4; optionIndex += 1) {
      const optionLine = nextTextLine(`option ${optionIndex + 1}`, questionNumber);
      options.push(optionLine.text);
    }

    const answerMarker = nextTextLine('the "Answer" marker', questionNumber);
    if (!/^answer\s*:?$/i.test(answerMarker.text)) {
      throw new Error(`Question ${questionNumber}: expected a separate line containing "Answer" after the four options.`);
    }
    if (answerMarker.images.length) {
      throw new Error(`Question ${questionNumber}: the Answer line cannot contain an image.`);
    }

    const answerLine = nextTextLine("the answer number (1, 2, 3 or 4)", questionNumber);
    if (answerLine.images.length || !/^[1-4]$/.test(answerLine.text)) {
      throw new Error(`Question ${questionNumber}: the answer must be a single number from 1 to 4 on the line after "Answer".`);
    }

    const image = questionImages[0] || null;
    questions.push({
      prompt,
      options,
      correct: Number(answerLine.text) - 1,
      imageFile: image?.file || null,
      imagePreview: image?.preview || "",
      image_path: null,
    });

    if (questions.length > 100) {
      throw new Error("A test can contain no more than 100 questions.");
    }
  }

  if (!questions.length) {
    throw new Error("No questions were found. Add a question, four options, an Answer line and an answer number.");
  }

  return questions;
}
