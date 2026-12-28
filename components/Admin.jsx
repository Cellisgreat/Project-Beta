import { cloneElement, useEffect, useState } from "react";
import { db, result, readable } from "../lib/client";
import { courses, lessons, products } from "../lib/catalog";
import { Heading, Action, useTask, Notice } from "./Member";
import { Field as AuthField} from "./Auth";
import { parseDocxQuestions } from "../lib/docx-question-importer";

function useRecords(load, dependencies) {
  const [state, setState] = useState({});
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setState({});
    load()
      .then((data) => {
        if (active) setState({ data });
      })
      .catch((error) => {
        if (active) setState({ error: readable(error) });
      });
    return () => {
      active = false;
    };
  }, [...dependencies, revision]);
  return { ...state, reload: () => setRevision((n) => n + 1) };
}
function Loading({ records }) {
  return records.error ? (
    <>
      <Notice text={records.error} />
      <Action quiet onClick={records.reload}>
        Try again
      </Action>
    </>
  ) : (
    <p role="status">Loading…</p>
  );
}
function Field({ label, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {cloneElement(children, { className: "input" })}
    </label>
  );
}
function ChoiceList({ label, value, options, placeholder, onChange }) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);
  useEffect(() => {
    if (!open) return;
    const close = (event) => {
      if (!event.target.closest?.(".choice-list")) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  return (
    <div className="field choice-list">
      <span className="field-label">{label}</span>
      <button
        type="button"
        className="input choice-list-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{selected?.label || placeholder}</span>
      </button>
      {open && (
        <div className="choice-list-menu" role="listbox">
          {placeholder && (
            <button
              type="button"
              className="choice-list-option"
              role="option"
              aria-selected={!value}
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              {placeholder}
            </button>
          )}
          {options.map((option) => (
            <button
              type="button"
              className="choice-list-option"
              role="option"
              aria-selected={option.value === value}
              key={option.value}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ImportMessage({ feedback }) {
  if (!feedback?.text) return null;
  const isError = feedback.type === "error";
  return (
    <div
      className={isError ? "feedback feedback--error" : "feedback feedback--success"}
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      style={{
        color: isError ? "#991b1b" : "#166534",
        background: isError ? "#fef2f2" : "#f0fdf4",
        border: `1px solid ${isError ? "#fecaca" : "#bbf7d0"}`,
        borderRadius: "10px",
        padding: "12px 16px",
        lineHeight: 1.5,
        marginTop: "16px",
      }}
    >
      {feedback.text}
    </div>
  );
}
const media = () => db.storage.from("course-media");
const prefixes = { placement: "pd", communication: "cm", video: "ve" };
function LessonEditor({ product, row, onSaved }) {
  const task = useTask();
  const [id] = useState(
    () => row?.lesson_id || prefixes[product] + "-" + crypto.randomUUID(),
  );
  const [uploaded, setUploaded] = useState({});
  async function upload(file, type) {
    if (!file?.size) return row?.[type + "_path"] || null;
    if (uploaded[type]?.file === file) return uploaded[type].path;
    const ext = file.name
      .split(".")
      .pop()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 10);
    const path =
      product + "/" + id + "/" + crypto.randomUUID() + (ext ? "." + ext : "");
    await result(
      media().upload(path, file, {
        contentType: file.type || "application/octet-stream",
      }),
    );
    setUploaded((previous) => ({ ...previous, [type]: { file, path } }));
    return path;
  }
  function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    task.run(async () => {
      const title = form.get("title").trim(),
        module_name = form.get("module").trim(),
        body = form.get("body").trim();
      if (!title || !module_name)
        throw Error("Enter a lesson title and module.");
      if (
        !body &&
        !form.get("video")?.size &&
        !form.get("resource")?.size &&
        !row?.video_path &&
        !row?.resource_path
      )
        throw Error(
          "Add lesson notes, a video or a resource before publishing.",
        );
      const video_path = await upload(form.get("video"), "video");
      const resource_path = await upload(form.get("resource"), "resource");
      const values = { title, module_name, body, video_path, resource_path };
      const table = db.from("lesson_material");
      await result(
        (row
          ? table.update(values).eq("lesson_id", id)
          : table.insert({ ...values, lesson_id: id, product })
        )
          .select("lesson_id")
          .single(),
      );
      onSaved(id);
    });
  }
  const group =
    row && lessons(product).find((l) => l.id === row.lesson_id)?.module;
  return (
    <form className="card admin-form" onSubmit={submit}>
      <fieldset disabled={task.busy}>
        <legend className="card-title">
          {row ? "Edit lesson" : "New lesson"}
        </legend>
        <Field label="Lesson title">
          <input
            name="title"
            required
            maxLength={200}
            defaultValue={row?.title}
          />
        </Field>
        <Field label="Module">
          <input
            name="module"
            list="module-names"
            required
            defaultValue={row?.module_name || group || ""}
            maxLength={120}
          />
        </Field>
        <datalist id="module-names">
          {courses[product].modules.map(([name]) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <Field label="Lesson notes">
          <textarea name="body" rows={5} defaultValue={row?.body} />
        </Field>
        <Field
          label={row?.video_path ? "Replace lesson video" : "Lesson video"}
        >
          <input name="video" type="file" accept="video/*" />
        </Field>
        {row?.video_path && (
          <p className="row-meta">A recording is available to buyers.</p>
        )}
        <Field
          label={
            row?.resource_path
              ? "Replace downloadable resource"
              : "Downloadable resource"
          }
        >
          <input name="resource" type="file" />
        </Field>
        <div className="card-actions">
          <Action disabled={task.busy}>
            {task.busy ? "Saving…" : "Publish lesson"}
          </Action>
        </div>
      </fieldset>
      <Notice text={task.notice} />
    </form>
  );
}
export function AdminCourses() {
  const [product, setProduct] = useState("placement"),
    [id, setId] = useState(""),
    [notice, setNotice] = useState("");
  const records = useRecords(
    () =>
      result(
        db
          .from("lesson_material")
          .select("*")
          .eq("product", product)
          .order("added_at")
          .order("lesson_id"),
      ),
    [product],
  );
  return (
    <>
      <div className="card admin-form">
        <ChoiceList
          label="Course"
          value={product}
          options={Object.entries(courses).map(([key, c]) => ({
            value: key,
            label: c.name,
          }))}
          onChange={(value) => {
            setProduct(value);
            setId("");
            setNotice("");
          }}
        />
        {records.data && (
          <ChoiceList
            label="Lesson"
            value={id}
            placeholder="Add a new lesson"
            options={records.data.map((r) => ({
              value: r.lesson_id,
              label: r.title,
            }))}
            onChange={(value) => {
              setId(value);
              setNotice("");
            }}
          />
        )}
      </div>
      <Notice text={notice} />
      {records.data ? (
        <LessonEditor
          key={product + id}
          product={product}
          row={records.data.find((r) => r.lesson_id === id)}
          onSaved={(saved) => {
            setId(saved);
            setNotice("Lesson published to " + courses[product].name + ".");
            records.reload();
          }}
        />
      ) : (
        <Loading records={records} />
      )}
    </>
  );
}

const blankQuestion = () => ({
  prompt: "",
  options: ["", "", "", ""],
  correct: 0,
  imageFile: null,
  imagePreview: "",
  imageRemoved: false,
});

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not preview the selected image."));
    reader.readAsDataURL(file);
  });
}

// Question images use deterministic Storage names instead of a database
// image_path column. This keeps the existing practice_questions schema intact.
function questionImageFolder(testId) {
  return `practice-tests/${testId}`;
}

function questionImagePath(testId, questionIndex) {
  return `${questionImageFolder(testId)}/question-${questionIndex}`;
}

async function uploadQuestionImage(testId, questionIndex, file) {
  const path = questionImagePath(testId, questionIndex);
  await result(
    media().upload(path, file, {
      contentType: file.type || "image/png",
      upsert: true,
    }),
  );
}

async function clearQuestionImages(testId) {
  const folder = questionImageFolder(testId);
  const files = await result(media().list(folder, { limit: 100 }));

  const paths = (files || [])
    .filter((file) => file?.name && file.id != null)
    .map((file) => `${folder}/${file.name}`);

  if (paths.length) {
    await result(media().remove(paths));
  }
}

async function syncQuestionImages(testId, questions) {
  // Draft edits can add/remove/reorder questions. Clear this test's old image
  // objects, then write each retained image to its new question index.
  await clearQuestionImages(testId);

  for (let index = 0; index < questions.length; index += 1) {
    const file = questions[index].imageFile;
    if (file) {
      await uploadQuestionImage(testId, index, file);
    }
  }
}

function TestEditor({ test, initial, onSaved }) {
  const [title, setTitle] = useState(test?.title || ""),
    [questions, setQuestions] = useState(
      initial.length ? initial : [blankQuestion()],
    ),
    [savedTestId, setSavedTestId] = useState(null),
    [importFeedback, setImportFeedback] = useState(null),
    [importBusy, setImportBusy] = useState(false);
  const task = useTask();

  function change(i, patch) {
    setQuestions((qs) => qs.map((q, n) => (n === i ? { ...q, ...patch } : q)));
  }

  async function importFile(file) {
    if (!file) return;

    // Older project versions of useTask do not expose clear().
    // The import feedback is managed locally, so clear() is optional.
    task.clear?.();
    setImportFeedback(null);
    setImportBusy(true);

    try {
      if (/\.docx$/i.test(file.name)) {
        const imported = await parseDocxQuestions(file);
        setQuestions(imported);
        setImportFeedback({
          type: "success",
          text: `Imported ${imported.length} question${imported.length === 1 ? "" : "s"} from Word. Review them before saving.`,
        });
        return;
      }

      if (/\.json$/i.test(file.name)) {
        let data;
        try {
          data = JSON.parse(await file.text());
        } catch {
          throw new Error("The JSON file is not valid. Check its quotes, commas and brackets, then try again.");
        }

        if (
          !data ||
          typeof data.title !== "string" ||
          !Array.isArray(data.questions) ||
          !data.questions.length ||
          data.questions.length > 100 ||
          data.questions.some(
            (q) =>
              !q ||
              typeof q.prompt !== "string" ||
              !q.prompt.trim() ||
              !Array.isArray(q.options) ||
              q.options.length !== 4 ||
              q.options.some((value) => typeof value !== "string" || !value.trim()) ||
              !Number.isInteger(q.correct) ||
              q.correct < 0 ||
              q.correct > 3,
          )
        ) {
          throw new Error("The JSON format is incorrect. Every question needs a prompt, exactly four non-empty options, and a correct value from 0 to 3.");
        }

        setTitle(data.title);
        setQuestions(
          data.questions.map((q) => ({
            ...q,
            imageFile: null,
            imagePreview: "",
            imageRemoved: false,
          })),
        );
        setImportFeedback({
          type: "success",
          text: "Imported from JSON. Review the questions before saving.",
        });
        return;
      }

      throw new Error("Choose a .docx Word document or a .json file.");
    } catch (error) {
      setImportFeedback({
        type: "error",
        text: error instanceof Error ? error.message : "The file could not be imported. Check the document and try again.",
      });
    } finally {
      setImportBusy(false);
    }
  }

  function save(e) {
    e.preventDefault();
    setImportFeedback(null);
    const release = e.nativeEvent.submitter?.value === "release";

    task.run(async () => {
      const questionsToSave = questions.map(
        ({ imageFile, imagePreview, imageRemoved, ...question }) =>
          question,
      );

      // Save as a draft first to obtain the test ID before syncing image files.
      // This also ensures a test is not published if image upload fails.
      const requestedId = test?.id ?? savedTestId ?? null;
      const savedId = await result(
        db.rpc("admin_save_test", {
          test_number: requestedId,
          test_title: title,
          questions: questionsToSave,
          release: false,
        }),
      );

      const testId = requestedId ?? savedId;
      if (testId == null) {
        throw Error(
          "The test was saved, but its ID was not returned. Refresh the page and check the test list.",
        );
      }

      setSavedTestId(testId);

      // Images are stored at:
      // practice-tests/<testId>/question-<zero-based-index>
      // No public.practice_questions.image_path column is needed.
      await syncQuestionImages(testId, questions);

      // Publish only after images have been uploaded successfully.
      if (release) {
        await result(
          db.rpc("admin_save_test", {
            test_number: testId,
            test_title: title,
            questions: questionsToSave,
            release: true,
          }),
        );
      }

      onSaved(testId, release);
      return release ? "Test published successfully." : "Draft saved successfully.";
    });
  }

  return (
    <form className="card admin-form" onSubmit={save}>
      <fieldset disabled={task.busy || importBusy || test?.published}>
        <legend className="card-title">
          {test?.published ? "Released test" : "Test editor"}
        </legend>
        {!test?.published && (
          <>
            <Field label="Import test from Word (.docx) or JSON">
              <input
                type="file"
                accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.json,application/json"
                disabled={task.busy || importBusy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  void importFile(file);
                  e.target.value = "";
                }}
              />
            </Field>
            {importBusy && (
              <p role="status" className="row-meta">
                Reading the document and checking its questions…
              </p>
            )}
            <details>
              <summary>Word document format</summary>
              <p>
                Put each item on its own Word paragraph (press Enter between
                lines). Each question must have a question line, four option
                lines, an Answer line, and the correct option number from 1 to
                4. An image can be inserted in the question paragraph or in its
                own paragraph immediately after the question.
              </p>
              <pre>{`Question 1
Option 1
Option 2
Option 3
Option 4
Answer
2

Question 2
[Insert image here]
Option 1
Option 2
Option 3
Option 4
Answer
4`}</pre>
              <p>
                Blank lines are ignored. The answer number 1–4 is converted to
                the internal option index 0–3.
              </p>
            </details>
            <details>
              <summary>JSON file format</summary>
              <pre>
                {JSON.stringify(
                  {
                    title: "Sample test",
                    questions: [
                      {
                        prompt: "What is 2 + 2?",
                        options: ["2", "3", "4", "5"],
                        correct: 2,
                      },
                    ],
                  },
                  null,
                  2,
                )}
              </pre>
              <p>Use 0 for the first correct option, through 3 for the fourth.</p>
            </details>
          </>
        )}
        <Field label="Test title">
          <input
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        {questions.map((q, i) => (
          <fieldset className="admin-question" key={i}>
            <legend>Question {i + 1}</legend>
            <Field label="Question">
              <textarea
                required
                rows={2}
                value={q.prompt}
                onChange={(e) => change(i, { prompt: e.target.value })}
              />
            </Field>
            {Boolean(q.imagePreview) && (
              <div className="admin-question-image">
                <img
                  src={q.imagePreview}
                  alt={`Image for question ${i + 1}`}
                  style={{ display: "block", maxWidth: "100%", maxHeight: 280, objectFit: "contain" }}
                />
                {!test?.published && (
                  <Action
                    type="button"
                    small
                    quiet
                    onClick={() =>
                      change(i, {
                        imageFile: null,
                        imagePreview: "",
                        imageRemoved: true,
                      })
                    }
                  >
                    Remove image
                  </Action>
                )}
              </div>
            )}
            {!test?.published && (
              <Field label={q.imageFile ? "Replace question image" : "Question image (optional)"}>
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      const imagePreview = await fileToDataUrl(file);
                      change(i, { imageFile: file, imagePreview, imageRemoved: false });
                    } catch (error) {
                      task.run(async () => { throw error; });
                    }
                  }}
                />
              </Field>
            )}
            <div className="admin-choices">
              {q.options.map((v, n) => (
                <Field key={n} label={"Option " + (n + 1)}>
                  <input
                    required
                    value={v}
                    onChange={(e) =>
                      change(i, {
                        options: q.options.map((s, k) =>
                          k === n ? e.target.value : s,
                        ),
                      })
                    }
                  />
                </Field>
              ))}
            </div>
            <Field label="Correct option">
              <select
                value={q.correct}
                onChange={(e) => change(i, { correct: Number(e.target.value) })}
              >
                {q.options.map((_, n) => (
                  <option key={n} value={n}>
                    Option {n + 1}
                  </option>
                ))}
              </select>
            </Field>
            {!test?.published && questions.length > 1 && (
              <Action
                type="button"
                small
                quiet
                onClick={() => setQuestions((qs) => qs.filter((_, n) => n !== i))}
              >
                Remove question
              </Action>
            )}
          </fieldset>
        ))}
        {!test?.published && (
          <div className="card-actions">
            <Action
              type="button"
              small
              quiet
              disabled={questions.length >= 100}
              onClick={() => setQuestions((qs) => [...qs, blankQuestion()])}
            >
              Add question
            </Action>
            <Action quiet value="draft">
              Save draft
            </Action>
            <Action value="release">Publish test</Action>
          </div>
        )}
      </fieldset>
      {importFeedback ? (
        <ImportMessage feedback={importFeedback} />
      ) : (
        <Notice text={task.notice} type={task.noticeType} />
      )}
    </form>
  );
}

function SelectedTest({ test, onSaved }) {
  const records = useRecords(
    async () => {
      if (!test) return [];

      const questions = await result(
        db.rpc("admin_test_questions", { test_number: test.id }),
      );

      return Promise.all(
        questions.map(async (question, index) => {
          let imageFile = null;
          let imagePreview = "";

          // Legacy tests without an image simply have no object at this path.
          // Download saved images as Blobs so they survive later draft edits,
          // question removal, and reordering.
          try {
            const path = questionImagePath(test.id, index);
            imageFile = await result(media().download(path));
            imagePreview = await fileToDataUrl(imageFile);
          } catch {
            imageFile = null;
            imagePreview = "";
          }

          return {
            ...question,
            imageFile,
            imagePreview,
            imageRemoved: false,
          };
        }),
      );
    },
    [test?.id],
  );

  return records.data ? (
    <TestEditor test={test} initial={records.data} onSaved={onSaved} />
  ) : (
    <Loading records={records} />
  );
}

export function AdminTests() {
  const [id, setId] = useState(""),
    [notice, setNotice] = useState({ text: "", type: "" });
  const records = useRecords(
    () =>
      result(
        db.from("practice_tests").select("id,title,published").order("id"),
      ),
    [],
  );
  if (!records.data) return <Loading records={records} />;
  return (
    <>
      <div className="card admin-form">
        <Field label="Practice test">
          <select
            value={id}
            onChange={(e) => {
              setId(e.target.value);
              setNotice({ text: "", type: "" });
            }}
          >
            <option value="">Create a test</option>
            {records.data.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} · {t.published ? "Released" : "Draft"}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Notice text={notice.text} type={notice.type} />
      <SelectedTest
        key={id}
        test={records.data.find((t) => String(t.id) === id)}
        onSaved={(saved, live) => {
          setId(String(saved));
          setNotice({
            text: live
              ? "Test released to Placement Decoded members."
              : "Draft saved.",
            type: "success",
          });
          records.reload();
        }}
      />
    </>
  );
}

function AccessGrant({ member, reload }) {
  const task = useTask();
  const available = [...Object.keys(courses), "cohort"].filter(
    (key) => !member.purchases.some((p) => p.product === key),
  );
  if (!available.length) return null;
  return (
    <form
      className="admin-grant"
      onSubmit={(e) => {
        e.preventDefault();
        const product = new FormData(e.currentTarget).get("product");
        task.run(async () => {
          await result(
            db.rpc("admin_grant_access", {
              member_id: member.user_id,
              product_key: product,
            }),
          );
          reload();
        });
      }}
    >
      <Field label="Grant access">
        <select name="product">
          {available.map((key) => (
            <option key={key} value={key}>
              {products[key]}
            </option>
          ))}
        </select>
      </Field>
      <Action small quiet disabled={task.busy}>
        Grant access
      </Action>
      <Notice text={task.notice} />
    </form>
  );
}
export function AdminDirectory({ buyers }) {
  const [query, setQuery] = useState(""),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(0),
    [open, setOpen] = useState({});
  const toggle = (id) =>
    setOpen((prev) => ({ ...prev, [id]: !prev[id] }));
  const records = useRecords(
    () =>
      result(
        db.rpc("admin_directory", {
          search_text: search,
          page_number: page,
          buyers_only: buyers,
        }),
      ),
    [search, page, buyers],
  );
  return (
    <>
      <form
        className="card admin-form admin-search"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(0);
          setSearch(query.trim());
        }}
      >
        <Field label="Find by email">
          <input
            type="search"
            name="search"
            placeholder="Email address"
            value={query}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              if (!next.trim() && search) {
                setPage(0);
                setSearch("");
              }
            }}
          />
        </Field>
        <Action small>Search</Action>
      </form>
      {records.data ? (
        <>
          {records.data.length > 0 && (
            <div className="card admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Joined</th>
                    <th>Access</th>
                    <th aria-label="Details" />
                  </tr>
                </thead>
                <tbody>
                  {records.data.slice(0, 25).map((m) => {
                    const isOpen = !!open[m.user_id];
                    return (
                      <tr key={m.user_id} className="admin-table-group">
                        <td colSpan={4} className="admin-table-cell-group">
                          <div
                            className={`admin-table-row${isOpen ? " is-open" : ""}`}
                          >
                            <button
                              type="button"
                              className="admin-row-trigger"
                              aria-expanded={isOpen}
                              onClick={() => toggle(m.user_id)}
                            >
                              <span className="admin-row-email">
                                {m.email || "Account without email"}
                              </span>
                              <span className="admin-row-joined">
                                {new Date(m.joined_at).toLocaleDateString(
                                  "en-IN",
                                )}
                              </span>
                              <span className="admin-row-count">
                                {m.purchases.length
                                  ? `${m.purchases.length} ${m.purchases.length === 1 ? "item" : "items"}`
                                  : "None"}
                              </span>
                              <span
                                className="admin-row-chevron"
                                aria-hidden="true"
                              >
                                ▾
                              </span>
                            </button>
                          </div>
                          {isOpen && (
                            <div className="admin-table-detail">
                              {m.purchases.map((p) => (
                                <div
                                  className="admin-purchase"
                                  key={p.product}
                                >
                                  <strong>{products[p.product]}</strong>
                                  <span>
                                    {new Date(p.date).toLocaleDateString(
                                      "en-IN",
                                    )}
                                  </span>
                                  <span>
                                    {p.order_total != null
                                      ? (products[p.sku] || p.sku) +
                                        " order · ₹" +
                                        p.order_total / 100
                                      : p.amount != null
                                        ? "₹" + p.amount
                                        : "Manual access"}
                                  </span>
                                  {p.reference && <small>{p.reference}</small>}
                                </div>
                              ))}
                              {!m.purchases.length && (
                                <p className="card-meta">
                                  No course access yet.
                                </p>
                              )}
                              {!buyers && (
                                <AccessGrant
                                  member={m}
                                  reload={records.reload}
                                />
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {!records.data.length && (
            <p role="status">No matching {buyers ? "purchases" : "users"}.</p>
          )}
          <div className="card-actions">
            <Action
              quiet
              small
              disabled={!page}
              onClick={() => setPage((n) => n - 1)}
            >
              Previous
            </Action>
            <span>Page {page + 1}</span>
            <Action
              quiet
              small
              disabled={records.data.length <= 25}
              onClick={() => setPage((n) => n + 1)}
            >
              Next
            </Action>
          </div>
        </>
      ) : (
        <Loading records={records} />
      )}
    </>
  );
}

export function AdminProfile({user, name, purchases, refresh }) {
  const isAdmin = true;
  const task = useTask(),
    [receipt, setReceipt] = useState(null),
    [confirmDelete, setConfirm] = useState(false),
    [history, setHistory] = useState([]),
    [err, setErr] = useState("");
  useEffect(() => {
    let active = true;
    result(
      db
        .from("checkout_orders")
        .select("id,sku,amount_paise,paid_at")
        .not("paid_at", "is", null)
        .eq("user_id", user.id),
    )
      .then((data) => {
        if (active) setHistory(data);
      })
      .catch((e) => {
        if (active) setErr(readable(e));
      });
    return () => {
      active = false;
    };
  }, [user.id, purchases]);
  return (
    <>
      <Heading label={name} title=""/>
      {isAdmin && <Action href="/profile" className="admin-panel-button">Open Member panel</Action>}
      {location.search.includes("payment=returned") && (
        <div className="card">
          <p className="card-title">Payment status</p>
          <p>
            Confirmed purchases appear below once the payment provider sends
            confirmation.
          </p>
          <Action small quiet onClick={refresh}>
            Refresh purchases
          </Action>
        </div>
      )}
      <div className="profile-grid">
        <div className="card">
          <p className="label">Purchases</p>
          {!purchases.length ? (
            <p className="card-meta">No purchases yet.</p>
          ) : (
            <div className="rows">
              {purchases.map((p) => (
                <div
                  className="row"
                  key={p.product}
                  style={{ gridTemplateColumns: "1fr auto" }}
                >
                  <div>
                    <p className="row-title">{products[p.product]}</p>
                    <p className="row-meta">
                      {p.amount_inr != null ? "₹" + p.amount_inr + " · " : ""}
                      {new Date(p.created_at).toLocaleDateString("en-IN")}
                    </p>
                  </div>
                  <Action small quiet onClick={() => setReceipt(p)}>
                    Receipt
                  </Action>
                </div>
              ))}
            </div>
          )}
          <Notice text={err} />
        </div>
      </div>
      {receipt && (
        <section className="card" aria-live="polite">
          <h2 className="card-title">Purchase record</h2>
          {(() => {
            const order = history.find((o) => o.id === receipt.reference);
            return (
              <>
                <p>
                  {products[order?.sku || receipt.product]} · {user.email}
                </p>
                <p>
                  {order
                    ? "Order total ₹" + order.amount_paise / 100
                    : receipt.amount_inr != null
                      ? "Amount ₹" + receipt.amount_inr
                      : "Amount recorded by your course provider"}
                </p>
                <p className="row-meta">
                  Reference · {receipt.reference || "Manual enrolment"} ·{" "}
                  {new Date(receipt.created_at).toLocaleDateString("en-IN")}
                </p>
              </>
            );
          })()}
          <div className="card-actions">
            <Action small quiet onClick={() => print()}>
              Print
            </Action>
            <Action small quiet onClick={() => setReceipt(null)}>
              Close
            </Action>
          </div>
        </section>
      )}
      <h2 className="section-title">Account</h2>
      <div className="cards cards--2">
        <div className="card">
          <p className="card-title">Log out</p>
          <p className="card-meta">You can log back in any time.</p>
          <div className="card-actions">
            <Action
              small
              quiet
              disabled={task.busy}
              onClick={() =>
                task.run(async () => {
                  await result(db.auth.signOut());
                  location.assign("/");
                })
              }
            >
              Log out
            </Action>
          </div>
        </div>
        <div className="card danger-zone">
          <p className="card-title">Delete account</p>
          <p className="card-meta">
            Removes your account, progress and course access. This cannot be
            undone.
          </p>
          <div className="card-actions">
            <Action quiet small onClick={() => setConfirm(true)}>
              Delete account
            </Action>
          </div>
        </div>
      </div>
      {confirmDelete && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            const value = new FormData(e.currentTarget).get("confirm");
            task.run(async () => {
              if (value !== user.email)
                throw Error("Enter your current email to confirm.");
              await result(db.rpc("delete_my_account"));
              await db.auth.signOut({ scope: "local" });
              location.replace("/");
            });
          }}
        >
          <AuthField
            id="confirm"
            type="email"
            label="Confirm deletion by entering your account email"
          />
          <div className="card-actions">
            <Action quiet type="button" onClick={() => setConfirm(false)}>
              Cancel
            </Action>
            <Action disabled={task.busy}>Permanently delete my account</Action>
          </div>
        </form>
      )}
      <Notice text={task.notice} />
    </>
  );
}
