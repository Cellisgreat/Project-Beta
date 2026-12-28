import { useState, useEffect } from "react";
import { db, result, readable } from "../lib/client";
import { Heading, Action, Empty, useTask, Notice } from "./Member";

// Set to true only if practice_keys.correct stores values 1, 2, 3, 4.
// Keep false when it stores values 0, 1, 2, 3.
const CORRECT_OPTION_IS_ONE_BASED = false;

export default function Tests({ owned = [], user }) {
  const [tests, setTests] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState({});
  const [correctAnswers, setCorrectAnswers] = useState({});
  const [summary, setSummary] = useState(null);
  const [err, setErr] = useState("");
  const [formError, setFormError] = useState("");
  const [answerKeyError, setAnswerKeyError] = useState("");
  const [selected, setSelected] = useState(0);
  const [rev, refresh] = useState(0);

  const mine = owned.includes("placement");
  const task = useTask();

  // Read the query string after mount (safe for Next.js server rendering)
  // and keep the selected test synchronized with browser back/forward.
  useEffect(() => {
    function readSelectedTest() {
      const id = Number(new URLSearchParams(window.location.search).get("id"));
      setSelected(Number.isFinite(id) && id > 0 ? id : 0);
    }

    readSelectedTest();
    window.addEventListener("popstate", readSelectedTest);
    return () => window.removeEventListener("popstate", readSelectedTest);
  }, []);

  useEffect(() => {
    if (!mine || !user?.id) return;

    let active = true;

    async function load() {
      const [testRows, attemptRows, questionRows] = await Promise.all([
        result(db.from("practice_tests").select("*").order("id")),
        result(
          db.from("test_attempts").select("*").eq("user_id", user.id),
        ),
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

      if (!active) return;

      const savedAttempt = attemptRows.find(
        (attemptRow) => String(attemptRow.test_id) === String(selected),
      );

      // Answer keys are requested only after the attempt is completed.
      // Preserve the test page if review-key loading fails, but retain the
      // actual error so the student is not left with a silently broken review.
      let keyMap = {};
      let keyLoadError = "";
      if (savedAttempt?.score != null && questionRows.length > 0) {
        try {
          const keyRows = await result(
            db.rpc("completed_test_answer_key", {
              test_number: selected,
            }),
          );

          keyMap = Object.fromEntries(
            (Array.isArray(keyRows) ? keyRows : []).map((key) => [
              String(key.question_id),
              Number(key.correct),
            ]),
          );

          if (Object.keys(keyMap).length !== questionRows.length) {
            keyLoadError =
              "The test was submitted, but the answer key returned an incomplete set of questions. Apply the latest test-result SQL migration.";
          }
        } catch (error) {
          keyLoadError = readable(error);
        }
      }

      // Question images use deterministic Storage names, so the database
      // does not need an image_path column.
      const imageFolder = `practice-tests/${selected}`;
      let imageFiles = [];
      try {
        imageFiles = await result(
          db.storage.from("course-media").list(imageFolder, { limit: 100 }),
        );
      } catch {
        // Text questions remain available even when the image list is empty
        // or the member does not have access to an image.
      }

      const availableImages = new Set(
        (imageFiles || []).filter((file) => file?.id != null).map((file) => file.name),
      );

      const questionsWithImages = await Promise.all(
        questionRows.map(async (question, index) => {
          const imageName = `question-${index}`;
          if (!availableImages.has(imageName)) {
            return { ...question, imageUrl: "" };
          }

          try {
            const signed = await result(
              db.storage
                .from("course-media")
                .createSignedUrl(`${imageFolder}/${imageName}`, 7200),
            );
            return { ...question, imageUrl: signed?.signedUrl || "" };
          } catch {
            return { ...question, imageUrl: "" };
          }
        }),
      );

      if (!active) return;

      setTests(testRows);
      setAttempts(attemptRows);
      setQuestions(questionsWithImages);
      setAnswers(savedAttempt?.answers || {});
      setCorrectAnswers(keyMap);
      setAnswerKeyError(keyLoadError);
      setErr("");
      setFormError("");
    }

    load().catch((error) => {
      if (active) setErr(readable(error));
    });

    return () => {
      active = false;
    };
  }, [mine, selected, user?.id, rev]);

  const test = tests?.find(
    (testRow) => String(testRow.id) === String(selected),
  );
  const attempt = attempts.find(
    (attemptRow) => String(attemptRow.test_id) === String(selected),
  );
  const finished = attempt?.score != null;

  function chooseAnswer(questionId, optionIndex, checked) {
    setAnswers((previous) => {
      const updated = { ...previous };

      // The CSS uses a square tick control. Although it is rendered as a
      // checkbox, the state permits exactly one selected option per question.
      if (checked) {
        updated[questionId] = optionIndex;
      } else if (Number(updated[questionId]) === optionIndex) {
        delete updated[questionId];
      }

      return updated;
    });
    setFormError("");
  }

  function save(finish) {
    if (finish) {
      if (questions.length === 0) {
        setFormError("This test has no questions to submit.");
        return;
      }

      const unanswered = questions.filter(
        (question) => answers[question.id] == null,
      );

      if (unanswered.length > 0) {
        setFormError(
          `Please answer all questions before submitting. ${unanswered.length} question${unanswered.length === 1 ? " is" : "s are"} unanswered.`,
        );
        return;
      }
    }

    setFormError("");

    task.run(async () => {
      const submittedAnswers = { ...answers };

      if (!finish) {
        await result(
          db.rpc("save_test", {
            test_number: selected,
            responses: submittedAnswers,
            finish: false,
          }),
        );

        refresh((value) => value + 1);
        return "Draft saved. You can resume this test later.";
      }

      // Submit and calculate the result breakdown in one protected RPC.
      // This avoids relying on a separate answer-key lookup to populate the
      // correct/incorrect counts in the result modal.
      const rawSummary = await result(
        db.rpc("submit_test_with_summary", {
          test_number: selected,
          responses: submittedAnswers,
        }),
      );

      // Supabase returns JSONB as an object. Accept a one-row array as well,
      // so the client remains compatible if the RPC is changed to RETURNS TABLE.
      const summaryData = Array.isArray(rawSummary)
        ? rawSummary[0]
        : rawSummary;

      const finalScore = Number(summaryData?.score);
      const correctCount = Number(summaryData?.correct);
      const totalCount = Number(summaryData?.total);

      if (
        !summaryData ||
        !Number.isFinite(finalScore) ||
        !Number.isInteger(correctCount) ||
        !Number.isInteger(totalCount) ||
        totalCount <= 0 ||
        correctCount < 0 ||
        correctCount > totalCount
      ) {
        throw new Error(
          "The test was submitted, but the database returned an invalid result summary. Check that the latest test-result SQL migration has been applied.",
        );
      }

      setAnswerKeyError("");
      setAnswers(submittedAnswers);

      // Update this attempt immediately so the page enters review mode without
      // relying on a second database read to update the UI.
      setAttempts((previous) => {
        const exists = previous.some(
          (attemptRow) =>
            String(attemptRow.test_id) === String(selected),
        );

        if (exists) {
          return previous.map((attemptRow) =>
            String(attemptRow.test_id) === String(selected)
              ? {
                  ...attemptRow,
                  answers: submittedAnswers,
                  score: finalScore,
                }
              : attemptRow,
          );
        }

        return [
          ...previous,
          {
            user_id: user.id,
            test_id: selected,
            answers: submittedAnswers,
            score: finalScore,
          },
        ];
      });

      setSummary({
        total: totalCount,
        correct: correctCount,
        score: finalScore,
      });

      refresh((value) => value + 1);
      return "Test submitted successfully.";
    });
  }

  return (
    <>
      {/* This wrapper is styled by .test-page-heading in the supplied CSS. */}
      <div className="test-page-heading">
        <Heading label="Practice tests" title="Online test practice.">
          Practice tests covering aptitude, reasoning and software
          fundamentals.
        </Heading>

        {selected > 0 && (
          <a className="crumb" href="/tests">
            ← All tests
          </a>
        )}
      </div>

      {!mine ? (
        <Empty title="Tests come with Placement Decoded.">
          <Action href="/checkout?product=placement">
            Unlock Placement Decoded
          </Action>
        </Empty>
      ) : err ? (
        <>
          <Notice text={err} type="error" />
          <Action onClick={() => refresh((value) => value + 1)}>
            Try again
          </Action>
        </>
      ) : !tests ? (
        <p role="status">Loading tests…</p>
      ) : selected > 0 ? (
        test?.published ? (
          <div className="quiz">
            <h2 className="section-title">{test.title}</h2>

            {finished && (
              <p className="score">Your score · {attempt.score}%</p>
            )}

            {formError && <Notice text={formError} type="error" />}

            <form
              onSubmit={(event) => {
                event.preventDefault();
                save(true);
              }}
            >
              {questions.map((question, questionIndex) => {
                const rawCorrect = correctAnswers[String(question.id)];
                const correctIndex =
                  rawCorrect == null
                    ? Number.NaN
                    : Number(rawCorrect) -
                      (CORRECT_OPTION_IS_ONE_BASED ? 1 : 0);
                const options = Array.isArray(question.options)
                  ? question.options
                  : [];

                return (
                  <div className="card test-question" key={question.id}>
                    <h3
                      className="test-question__prompt"
                      id={`question-${question.id}`}
                    >
                      {questionIndex + 1}. {question.prompt}
                    </h3>

                    {question.imageUrl && (
                      <img
                        className="test-question__image"
                        src={question.imageUrl}
                        alt={`Image for question ${questionIndex + 1}`}
                        loading="lazy"
                        style={{
                          display: "block",
                          width: "auto",
                          maxWidth: "100%",
                          maxHeight: 420,
                          objectFit: "contain",
                          margin: "0 0 1rem",
                        }}
                      />
                    )}

                    <fieldset
                      className="test-question__options"
                      disabled={finished || task.busy}
                      aria-labelledby={`question-${question.id}`}
                    >
                      <legend className="sr-only">
                        Select one answer
                      </legend>

                      {options.map((option, optionIndex) => {
                        const chosen =
                          answers[question.id] != null &&
                          Number(answers[question.id]) === optionIndex;
                        const correct =
                          Number.isInteger(correctIndex) &&
                          correctIndex === optionIndex;

                        let optionClass = "test-option";
                        if (finished && correct) {
                          optionClass += " is-correct";
                        } else if (finished && chosen) {
                          optionClass += " is-wrong";
                        }

                        return (
                          <label className={optionClass} key={optionIndex}>
                            <input
                              className="test-option__radio"
                              type="checkbox"
                              name={`q${question.id}`}
                              value={optionIndex}
                              checked={chosen}
                              disabled={finished || task.busy}
                              onChange={(event) =>
                                chooseAnswer(
                                  question.id,
                                  optionIndex,
                                  event.target.checked,
                                )
                              }
                            />

                            <span>{option}</span>

                            {finished && correct && (
                              <span className="answer-label">
                                {chosen
                                  ? "Your answer · Correct"
                                  : "Correct answer"}
                              </span>
                            )}

                            {finished && chosen && !correct && (
                              <span className="answer-label">
                                Your answer · Incorrect
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </fieldset>
                  </div>
                );
              })}

              {!finished && (
                <div className="card-actions">
                  <Action disabled={task.busy}>
                    {task.busy ? "Submitting..." : "Submit answers"}
                  </Action>

                  <Action
                    quiet
                    type="button"
                    disabled={task.busy}
                    onClick={() => save(false)}
                  >
                    {task.busy ? "Saving..." : "Save and resume later"}
                  </Action>
                </div>
              )}
            </form>

            {task.notice && task.noticeType !== "success" && (
              <Notice
                text={task.notice}
                type={task.noticeType === "error" ? "error" : undefined}
              />
            )}
            {finished && answerKeyError && (
              <Notice
                text={`Your score was saved, but answer review could not load: ${answerKeyError}`}
                type="error"
              />
            )}

            {/* The following class names match the result-popup CSS exactly. */}
            {summary && (
              <div
                className="test-result-backdrop"
                onClick={(event) => {
                  if (event.target === event.currentTarget) {
                    setSummary(null);
                  }
                }}
              >
                <section
                  className="test-result-modal"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="test-result-title"
                >
                  <button
                    type="button"
                    className="test-result-close"
                    aria-label="Close"
                    onClick={() => setSummary(null)}
                  >
                    ×
                  </button>

                  <p className="test-result-label">TEST SUBMITTED</p>
                  <h2 id="test-result-title">Your test summary</h2>

                  <p className="test-result-score">
                    {summary.score == null ? "—" : `${summary.score}%`}
                  </p>
                  <p className="test-result-score-label">Final score</p>

                  <div className="test-result-divider" />

                  <div className="test-result-details">
                    <p>
                      <span>Correct answers</span>
                      <strong>
                        {summary.correct == null
                          ? "—"
                          : `${summary.correct} / ${summary.total}`}
                      </strong>
                    </p>
                    <p>
                      <span>Incorrect answers</span>
                      <strong>
                        {summary.correct == null
                          ? "—"
                          : summary.total - summary.correct}
                      </strong>
                    </p>
                    <p>
                      <span>Total questions</span>
                      <strong>{summary.total}</strong>
                    </p>
                  </div>

                  <button
                    type="button"
                    className="test-result-button"
                    onClick={() => setSummary(null)}
                  >
                    View answer review
                  </button>
                </section>
              </div>
            )}
          </div>
        ) : (
          <Empty title="This test is not available.">
            <Action href="/tests">All tests</Action>
          </Empty>
        )
      ) : (
        <div className="rows">
          {tests.map((testRow) => {
            const testAttempt = attempts.find(
              (attemptRow) =>
                String(attemptRow.test_id) === String(testRow.id),
            );

            return (
              <div className="row" key={testRow.id}>
                <span
                  className={
                    "row-num " +
                    (!testRow.published
                      ? "row-num--soon"
                      : testAttempt?.score != null
                        ? "row-num--done"
                        : "")
                  }
                >
                  {testRow.id}
                </span>

                <div className="row-main">
                  <p className="row-title">
                    Test {testRow.id} · {testRow.title}
                  </p>
                  <p className="row-meta">
                    {testAttempt?.score != null
                      ? "Completed"
                      : testAttempt
                        ? "In progress"
                        : testRow.published
                          ? "Ready"
                          : "Awaiting release"}
                  </p>
                </div>

                <div className="row-end">
                  {testAttempt?.score != null && (
                    <span className="score">{testAttempt.score}%</span>
                  )}

                  {testRow.published ? (
                    <Action quiet small href={`/tests?id=${testRow.id}`}>
                      {testAttempt?.score != null
                        ? "Review"
                        : testAttempt
                          ? "Resume"
                          : "Start"}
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
