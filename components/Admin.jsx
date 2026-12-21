import { cloneElement, useEffect, useState } from "react";
import { db, result, readable } from "../lib/client";
import { courses, lessons, products } from "../lib/catalog";
import { Heading, Action, useTask, Notice } from "./Member";
import { Field as AuthField} from "./Auth";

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
});
function TestEditor({ test, initial, onSaved }) {
  const [title, setTitle] = useState(test?.title || ""),
    [questions, setQuestions] = useState(
      initial.length ? initial : [blankQuestion()],
    );
  const task = useTask();
  function change(i, patch) {
    setQuestions((qs) => qs.map((q, n) => (n === i ? { ...q, ...patch } : q)));
  }
  async function importFile(file) {
    if (!file) return;
    return task.run(async () => {
      const data = JSON.parse(await file.text());
      if (
        typeof data.title !== "string" ||
        !Array.isArray(data.questions) ||
        !data.questions.length ||
        data.questions.length > 100 ||
        data.questions.some(
          (q) =>
            !q ||
            typeof q.prompt !== "string" ||
            !Array.isArray(q.options) ||
            q.options.length !== 4 ||
            q.options.some((v) => typeof v !== "string") ||
            !Number.isInteger(q.correct) ||
            q.correct < 0 ||
            q.correct > 3,
        )
      )
        throw Error("Use the JSON format shown below.");
      setTitle(data.title);
      setQuestions(data.questions);
      return "Imported. Review the questions before saving.";
    });
  }
  function save(e) {
    e.preventDefault();
    const release = e.nativeEvent.submitter?.value === "release";
    task.run(async () => {
      const id = await result(
        db.rpc("admin_save_test", {
          test_number: test?.id ?? null,
          test_title: title,
          questions,
          release,
        }),
      );
      onSaved(id, release);
    });
  }
  return (
    <form className="card admin-form" onSubmit={save}>
      <fieldset disabled={task.busy || test?.published}>
        <legend className="card-title">
          {test?.published ? "Released test" : "Test editor"}
        </legend>
        {!test?.published && (
          <>
            <Field label="Import test from JSON">
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => importFile(e.target.files[0])}
              />
            </Field>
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
              <p>
                Use 0 for the first correct option, through 3 for the fourth.
              </p>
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
                onClick={() =>
                  setQuestions((qs) => qs.filter((_, n) => n !== i))
                }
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
      <Notice text={task.notice} />
    </form>
  );
}
function SelectedTest({ test, onSaved }) {
  const records = useRecords(
    () =>
      test
        ? result(db.rpc("admin_test_questions", { test_number: test.id }))
        : Promise.resolve([]),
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
