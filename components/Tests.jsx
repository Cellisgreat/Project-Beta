import { useState, useEffect } from "react";
import { db, result, readable } from "../lib/client";
import { Heading, Action, Empty, useTask, Notice } from "./Member";
export default function Tests({ owned, user }) {
  const [tests, setTests] = useState(null),
    [attempts, setAttempts] = useState([]),
    [questions, setQuestions] = useState([]),
    [answers, setAnswers] = useState({}),
    [err, setErr] = useState(""),
    [rev, refresh] = useState(0);
  const selected = Number(new URLSearchParams(location.search).get("id")),
    mine = owned.includes("placement"),
    task = useTask();
  useEffect(() => {
    if (!mine) return;
    let active = true;
    async function load() {
      const [ts, as, qs] = await Promise.all([
        result(db.from("practice_tests").select("*").order("id")),
        result(db.from("test_attempts").select("*").eq("user_id", user.id)),
        selected
          ? result(
              db
                .from("practice_questions")
                .select("*")
                .eq("test_id", selected)
                .order("id"),
            )
          : [],
      ]);
      const questionsWithImages = await Promise.all(
        qs.map(async (question) => {
          if (!question.image_path) return { ...question, imageUrl: "" };
          const signed = await result(
            db.storage
              .from("course-media")
              .createSignedUrl(question.image_path, 7200),
          );
          return { ...question, imageUrl: signed.signedUrl };
        }),
      );
      if (active) {
        setTests(ts);
        setAttempts(as);
        setQuestions(questionsWithImages);
        setAnswers(as.find((a) => a.test_id === selected)?.answers || {});
        setErr("");
      }
    }
    load().catch((e) => {
      if (active) setErr(readable(e));
    });
    return () => {
      active = false;
    };
  }, [mine, selected, user.id, rev]);
  const test = tests?.find((t) => t.id === selected),
    attempt = attempts.find((a) => a.test_id === selected),
    finished = attempt?.score != null;
  function save(finish) {
    task.run(async () => {
      const score = await result(
        db.rpc("save_test", {
          test_number: selected,
          responses: answers,
          finish,
        }),
      );
      if (finish) refresh((n) => n + 1);
      return finish
        ? "Submitted. Your score is " + score + "%."
        : "Draft saved. You can resume this test later.";
    });
  }
  return (
    <>
      <Heading label="Practice tests" title="Online test practice.">
        Practice tests covering aptitude, reasoning and software
        fundamentals.
      </Heading>
      {!mine ? (
        <Empty title="Tests come with Placement Decoded.">
          <Action href="/checkout?product=placement">
            Unlock Placement Decoded
          </Action>
        </Empty>
      ) : err ? (
        <>
          <Notice text={err} />
          <Action onClick={() => refresh((n) => n + 1)}>Try again</Action>
        </>
      ) : !tests ? (
        <p role="status">Loading tests…</p>
      ) : selected ? (
        test?.published ? (
          <div className="quiz">
            <a className="crumb" href="/tests">
              ← All tests
            </a>
            <h2 className="section-title">{test.title}</h2>
            {finished && <p className="score">Your score · {attempt.score}%</p>}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save(true);
              }}
            >
              {questions.map((q, i) => (
                <fieldset
                  className="card"
                  key={q.id}
                  disabled={finished || task.busy}
                >
                  <legend>
                    {i + 1}. {q.prompt}
                  </legend>
                  {q.imageUrl && (
                    <img
                      src={q.imageUrl}
                      alt={`Image for question ${i + 1}`}
                      loading="lazy"
                      style={{
                        display: "block",
                        maxWidth: "100%",
                        maxHeight: 420,
                        objectFit: "contain",
                        margin: "0.75rem 0 1rem",
                      }}
                    />
                  )}
                  {q.options.map((text, n) => (
                    <label key={n}>
                      <input
                        type="radio"
                        name={"q" + q.id}
                        required
                        checked={answers[q.id] === n}
                        onChange={() => setAnswers({ ...answers, [q.id]: n })}
                      />
                      {text}
                    </label>
                  ))}
                </fieldset>
              ))}
              {!finished && (
                <div className="card-actions">
                  <Action disabled={task.busy}>Submit answers</Action>
                  <Action
                    quiet
                    type="button"
                    disabled={task.busy}
                    onClick={() => save(false)}
                  >
                    Save and resume later
                  </Action>
                </div>
              )}
            </form>
            <Notice text={task.notice} />
          </div>
        ) : (
          <Empty title="This test is not available.">
            <Action href="/tests">All tests</Action>
          </Empty>
        )
      ) : (
        <div className="rows">
          {tests.map((t) => {
            const a = attempts.find((a) => a.test_id === t.id);
            return (
              <div className="row" key={t.id}>
                <span
                  className={
                    "row-num " +
                    (!t.published
                      ? "row-num--soon"
                      : a?.score != null
                        ? "row-num--done"
                        : "")
                  }
                >
                  {t.id}
                </span>
                <div className="row-main">
                  <p className="row-title">
                    Test {t.id} · {t.title}
                  </p>
                  <p className="row-meta">
                    {a?.score != null
                      ? "Completed"
                      : a
                        ? "In progress"
                        : t.published
                          ? "Ready"
                          : "Awaiting release"}
                  </p>
                </div>
                <div className="row-end">
                  {a?.score != null && (
                    <span className="score">{a.score}%</span>
                  )}
                  {t.published ? (
                    <Action quiet small href={"/tests?id=" + t.id}>
                      {a?.score != null ? "Review" : a ? "Resume" : "Start"}
                    </Action>
                  ) : (
                    <span className="pill pill--soon">Coming soon</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
