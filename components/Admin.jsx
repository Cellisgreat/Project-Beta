import { cloneElement, useEffect, useState } from "react";
import { db, result, readable } from "../lib/client";
import { courses, lessons, products } from "../lib/catalog";
import { Action, Notice, useTask } from "./Member";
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
        <Field label="Course">
          <select
            value={product}
            onChange={(e) => {
              setProduct(e.target.value);
              setId("");
              setNotice("");
            }}
          >
            {Object.entries(courses).map(([key, c]) => (
              <option key={key} value={key}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        {records.data && (
          <Field label="Lesson">
            <select
              value={id}
              onChange={(e) => {
                setId(e.target.value);
                setNotice("");
              }}
            >
              <option value="">Add a new lesson</option>
              {records.data.map((r) => (
                <option key={r.lesson_id} value={r.lesson_id}>
                  {r.title}
                </option>
              ))}
            </select>
          </Field>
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
  image_path: null,
});

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not preview the selected image."));
    reader.readAsDataURL(file);
  });
}

function imageExtension(file) {
  const fromName = file?.name?.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  if (fromName && /^[a-z0-9]{1,8}$/.test(fromName)) return fromName;
  const fromType = file?.type?.split("/")[1]?.toLowerCase();
  return fromType === "jpeg" ? "jpg" : fromType || "png";
}

async function uploadQuestionImage(testId, file) {
  const extension = imageExtension(file);
  const path = `practice-tests/${testId}/${crypto.randomUUID()}.${extension}`;
  await result(
    media().upload(path, file, {
      contentType: file.type || "image/png",
      upsert: false,
    }),
  );
  return path;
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
            image_path: null,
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
      const savedId = await result(
        db.rpc("admin_save_test", {
          test_number: test?.id ?? savedTestId ?? null,
          test_title: title,
          questions: questions.map(({ imageFile, imagePreview, image_path, ...q }) => q),
          release,
        }),
      );
      const testId = test?.id ?? savedTestId ?? savedId;
      if (testId == null) {
        throw Error("The test was saved, but its ID was not returned. Refresh the page and check the test list.");
      }

      setSavedTestId(testId);

      // Images are stored separately from the existing question JSON so the
      // current admin_save_test and save_test database functions remain intact.
      for (let index = 0; index < questions.length; index += 1) {
        const question = questions[index];
        const imagePath = question.imageFile
          ? await uploadQuestionImage(testId, question.imageFile)
          : question.image_path || "";
        await result(
          db.rpc("admin_set_question_image", {
            test_number: String(testId),
            question_index: index,
            image_storage_path: imagePath,
          }),
        );
      }

      onSaved(testId, release);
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
            {(q.imagePreview || q.image_path) && (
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
                        image_path: null,
                      })
                    }
                  >
                    Remove image
                  </Action>
                )}
              </div>
            )}
            {!test?.published && (
              <Field label={q.image_path || q.imageFile ? "Replace question image" : "Question image (optional)"}>
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      const imagePreview = await fileToDataUrl(file);
                      change(i, { imageFile: file, imagePreview, image_path: null });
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
      const [questions, mediaRows] = await Promise.all([
        result(db.rpc("admin_test_questions", { test_number: test.id })),
        result(
          db
            .from("practice_questions")
            .select("image_path")
            .eq("test_id", test.id)
            .order("id"),
        ),
      ]);
      return Promise.all(
        questions.map(async (question, index) => {
          const imagePath = question.image_path || mediaRows[index]?.image_path || null;
          const imagePreview = imagePath
            ? (
                await result(
                  media().createSignedUrl(imagePath, 7200),
                )
              ).signedUrl
            : "";
          return {
            ...question,
            image_path: imagePath,
            imagePreview,
            imageFile: null,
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
    [notice, setNotice] = useState("");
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
              setNotice("");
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
      <Notice text={notice} />
      <SelectedTest
        key={id}
        test={records.data.find((t) => String(t.id) === id)}
        onSaved={(saved, live) => {
          setId(String(saved));
          setNotice(
            live
              ? "Test released to Placement Decoded members."
              : "Draft saved.",
          );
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
  const [search, setSearch] = useState(""),
    [page, setPage] = useState(0);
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
          setSearch(new FormData(e.currentTarget).get("search").trim());
        }}
      >
        <Field label="Find by email">
          <input type="search" name="search" placeholder="Email address" />
        </Field>
        <Action small>Search</Action>
      </form>
      {records.data ? (
        <>
          <div className="admin-list">
            {records.data.slice(0, 25).map((m) => (
              <article className="card" key={m.user_id}>
                <h2 className="card-title">
                  {m.email || "Account without email"}
                </h2>
                <p className="row-meta">
                  Joined {new Date(m.joined_at).toLocaleDateString("en-IN")}
                </p>
                {m.purchases.map((p) => (
                  <div className="admin-purchase" key={p.product}>
                    <strong>{products[p.product]}</strong>
                    <span>{new Date(p.date).toLocaleDateString("en-IN")}</span>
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
                  <p className="card-meta">No course access yet.</p>
                )}
                {!buyers && <AccessGrant member={m} reload={records.reload} />}
              </article>
            ))}
          </div>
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
