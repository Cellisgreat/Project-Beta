import { useState, useEffect, useRef } from "react";
import Head from "next/head";
import { db } from "../lib/client";
import People from "../components/People";
export default function Home() {
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (sessionStorage.getItem("loggedOut") == "loggedOutValue"){
      setMessage("Successfully Logged Out");
      sessionStorage.removeItem("loggedOut");
    }
  }, []);
  useEffect(() => {
    if (message){
      const timer = setTimeout(() => setMessage(""), 2000);
      return () => clearTimeout(timer);
    }
  }, [message]);
  console.log("message is:", message);
  const [placementPrice, setPlacementPrice] = useState(null),
    [tile, setTile] = useState(0),
    [signedIn, setSignedIn] = useState(false),
    [videoReady, setReady] = useState(false),
    [paused, setPaused] = useState(true);
  const video = useRef(null),
    heroUrl = process.env.NEXT_PUBLIC_HERO_VIDEO_URL;
  const wide = () => matchMedia("(min-width:64rem)").matches;
  function choose(n) {
    setTile(tile === n && !wide() ? 0 : n);
    requestAnimationFrame(() => {
      const el = document.querySelector(".tile.is-open");
      if (el && !wide() && el.getBoundingClientRect().top < 0)
        el.scrollIntoView({ block: "start" });
    });
  }
  async function toggleVideo() {
    if (video.current.paused) {
      try {
        await video.current.play();
        setPaused(false);
      } catch {
        setPaused(true);
      }
    } else {
      video.current.pause();
      setPaused(true);
    }
  }
  function startVideo() {
    setReady(true);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) toggleVideo();
  }
  useEffect(() => {
    let activePage = true;
    db.rpc("placement_price").then(({ data }) => {
      if (activePage && [499, 799].includes(data)) setPlacementPrice(data);
    });
    const query = matchMedia("(min-width:64rem)");
    const restore = () => {
      if (query.matches) setTile((t) => t || 1);
    };
    query.addEventListener("change", restore);
    const {
      data: { subscription },
    } = db.auth.onAuthStateChange((_e, session) =>
      setSignedIn(Boolean(session)),
    );
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }),
      { threshold: 0.05 },
    );
    document.querySelectorAll(".reveal").forEach((el) => io.observe(el));
    document.documentElement.classList.add("js");
    const nav = [...document.querySelectorAll("[data-nav]")];
    function active() {
      let current;
      for (const a of nav)
        if (
          document.querySelector(a.hash).getBoundingClientRect().top <=
          innerHeight * 0.4
        )
          current = a;
      nav.forEach((a) =>
        a === current
          ? a.setAttribute("aria-current", "true")
          : a.removeAttribute("aria-current"),
      );
    }
    active();
    window.addEventListener("scroll", active, { passive: true });
    return () => {
      activePage = false;
      io.disconnect();
      subscription.unsubscribe();
      query.removeEventListener("change", restore);
      window.removeEventListener("scroll", active);
      document.documentElement.classList.remove("js");
    };
  }, []);
  return (
    <>
      <Head>
        <meta
          name="description"
          content="Project Beta self-paced placement, communication and video courses for college students."
        />
      </Head>
      {message && <div className = "feedback" style={{ textAlign: "center"}}>{message}</div>}
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <header className="site-header band-dark">
        <div className="header-inner">
          <a
            className="brand"
            href="#top"
            aria-label="Project Beta, back to top"
          >
            Project
            <br />
            Beta
          </a>
          <nav className="nav" aria-label="Sections">
            <a href="#courses" data-nav="">
              Courses
            </a>
            <a href="#bundles" data-nav="">
              Bundles
            </a>
            <a className="nav-optional" href="#interviews" data-nav="">
              Interviews
            </a>
            <a href="#cohort" data-nav="">
              Cohort
            </a>
            <a href="#faq" data-nav="">
              FAQ
            </a>
            <a className="nav-login" href={signedIn ? "/dashboard" : "/login"}>
              {signedIn ? "Dashboard" : "Log in"}
            </a>
          </nav>
          <div className="header-right">
            <a
              className="header-login"
              href={signedIn ? "/dashboard" : "/login"}
            >
              {signedIn ? "Dashboard" : "Log in"}
            </a>
            <a className="header-cta" href="#bundles">
              <span>All 3 for ₹1,299</span>
            </a>
          </div>
        </div>
      </header>

      <main id="main">
        <section
          id="top"
          className={"hero band-dark" + (videoReady ? " has-video" : "")}
          aria-labelledby="hero-title"
        >
          <div className="hero-media" aria-hidden="true">
            {heroUrl && (
              <video
                ref={video}
                className="hero-video"
                muted
                loop
                playsInline
                preload="metadata"
                onLoadedData={startVideo}
              >
                <source src={heroUrl} />
              </video>
            )}
            <div className="hero-scrim"></div>
          </div>
          <button
            className={"video-toggle" + (paused ? " is-paused" : "")}
            type="button"
            hidden={!videoReady}
            onClick={toggleVideo}
          >
            <span className="video-toggle-icon" aria-hidden="true"></span>
            <span className="video-toggle-label">
              {paused ? "Play video" : "Pause video"}
            </span>
          </button>

          <div className="wrap hero-grid">
            <p className="label hero-meta reveal">
              Self-paced courses
              <br />
              For college students
            </p>
            <p className="label hero-facts reveal" style={{ "--d": ".05s" }}>
              Three courses
              <br />
              One-time price
              <br />
              From ₹499
            </p>
            <h1
              id="hero-title"
              className="hero-title reveal"
              style={{ "--d": ".08s" }}
            >
              Project
              <br />
              <span className="hero-indent">Beta</span>
            </h1>
            <blockquote className="hero-quote reveal" style={{ "--d": ".14s" }}>
              <p>Learn from the pros.</p>
            </blockquote>
            <p className="hero-lede reveal" style={{ "--d": ".18s" }}>
              Ten people who cracked high-package software placements, broken
              down so you can copy what worked. Plus the communication skills,
              video editing and content creation that go with it.
            </p>
            <div className="cta-row reveal" style={{ "--d": ".22s" }}>
              <a className="button button--buy" href="#courses">
                Start learning
              </a>
              <a className="arrow-link" href="#free">
                <span className="arrow-circle" aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </span>
                <span>Get the free roadmap</span>
              </a>
            </div>
          </div>
        </section>

        <section id="free" className="free" aria-labelledby="free-title">
          <div className="wrap">
            <div className="free-panel reveal">
              <p className="eyebrow">Free</p>
              <h2 id="free-title" className="headline headline--small">
                {process.env.NEXT_PUBLIC_FREE_INTERVIEW_URL
                  ? "Start with one full interview breakdown."
                  : "Start with the free placement roadmap."}
              </h2>
              <p className="free-text">
                {process.env.NEXT_PUBLIC_FREE_INTERVIEW_URL
                  ? "One interview breakdown and a placement roadmap PDF, free with your account."
                  : "A four-week placement roadmap PDF, free with your account. The interview breakdown will appear here when published."}
              </p>

              <a className="button" href="/free">
                Get it free
              </a>
            </div>
          </div>
        </section>

        <section
          id="courses"
          className="courses"
          aria-labelledby="courses-title"
        >
          <div className="wrap">
            <div className="section-head reveal">
              <p className="eyebrow">Courses</p>
              <h2 id="courses-title" className="headline">
                Three courses.
                <br />
                Each does one job.
              </h2>
              <p className="section-sub">
                Pick a course to see everything inside it. No overlap: Placement
                Decoded is the technical side and the job hunt; Communication
                &amp; Networking is the HR round and how you talk to people.
              </p>
            </div>

            <div className="tiles reveal" style={{ "--d": ".06s" }}>
              <article
                className={tile === 1 ? "tile is-open" : "tile"}
                id="placement-decoded"
              >
                <h3 className="tile-heading">
                  <button
                    className="tile-toggle"
                    type="button"
                    aria-expanded={tile === 1}
                    onClick={() => (tile === 1) ? choose(0) : choose(1)}
                    aria-controls="tile-1-body"
                    id="tile-1-btn"
                  >
                    <span className="tile-tag">Start here</span>
                    <span className="tile-name">Placement Decoded</span>
                    <span className="tile-sub">Software placements</span>
                    <span className="tile-price">
                      <span className="amount">
                        {placementPrice ? "₹" + placementPrice : "From ₹499"}
                      </span>
                    </span>
                    <span className="tile-meta">
                      Early-bird, first 100 buyers &middot; then ₹799
                    </span>
                    <span className="tile-cue">See what&rsquo;s inside</span>
                    <span className="tile-plus" aria-hidden="true"></span>
                  </button>
                </h3>
                <div
                  className="tile-body"
                  id="tile-1-body"
                  role="region"
                  aria-labelledby="tile-1-btn"
                  hidden={tile !== 1}
                >
                  <p className="tile-job">
                    For the technical rounds, the online tests and the job hunt.
                  </p>
                  <h4>What&rsquo;s inside</h4>
                  <ul className="inside">
                    <li>
                      <strong>10 interviews</strong> with people who cracked
                      high-package software placements, each with an analysis of
                      what to copy
                    </li>
                    <li>
                      <strong>10 online test practice tests</strong> in real
                      test software: 5 at launch, 5 more within 3 weeks
                    </li>
                    <li>
                      <strong>LinkedIn optimiser guide</strong>, so your profile
                      shows up when recruiters search
                    </li>
                    <li>
                      <strong>What to do, and what not to do,</strong> during
                      placement season
                    </li>
                    <li>
                      <strong>An off-campus job hunt system</strong>
                    </li>
                    <li>
                      <strong>AI mock interview setup:</strong> a step-by-step
                      guide plus ready prompts for a free AI tool. Not separate
                      software.
                    </li>
                    <li>
                      <strong>₹200 off</strong> Communication &amp; Networking
                    </li>
                  </ul>
                  <div
                    className="demo-slot"
                    aria-label="AI mock interview demo"
                  >
                    {process.env.NEXT_PUBLIC_DEMO_VIDEO_URL ? (
                      <video
                        controls
                        src={process.env.NEXT_PUBLIC_DEMO_VIDEO_URL}
                      />
                    ) : (
                      <span>AI mock interview demo · awaiting publication</span>
                    )}
                  </div>
                  <div className="tile-actions">
                    <a
                      className="button button--buy"
                      href="/checkout?product=placement"
                    >
                      {placementPrice
                        ? "Buy for ₹" + placementPrice
                        : "Check price"}
                    </a>
                    <a
                      className="button button--quiet"
                      href="/checkout?product=pair"
                    >
                      Add Communication: both for ₹899
                    </a>
                  </div>
                  <p className="tile-nudge">
                    Most placement students need both. Together they cost ₹399
                    less than buying separately at regular prices.
                  </p>
                </div>
              </article>

              <article
                className={tile === 2 ? "tile is-open" : "tile"}
                id="communication"
              >
                <h3 className="tile-heading">
                  <button
                    className="tile-toggle"
                    type="button"
                    aria-expanded={tile === 2}
                    onClick={() => (tile === 2) ? choose(0) : choose(2)}
                    aria-controls="tile-2-body"
                    id="tile-2-btn"
                  >
                    <span className="tile-tag">The HR round</span>
                    <span className="tile-name">
                      Communication &amp; Networking
                    </span>
                    <span className="tile-sub">Speaking and referrals</span>
                    <span className="tile-price">
                      <span className="amount">₹499</span>
                    </span>
                    <span className="tile-meta">
                      ₹299 with your eligible member discount
                    </span>
                    <span className="tile-cue">See what&rsquo;s inside</span>
                    <span className="tile-plus" aria-hidden="true"></span>
                  </button>
                </h3>
                <div
                  className="tile-body"
                  id="tile-2-body"
                  role="region"
                  aria-labelledby="tile-2-btn"
                  hidden={tile !== 2}
                >
                  <p className="tile-job">
                    For the HR round, speaking, LinkedIn networking and referral
                    messages. Editing for clients? This is also the course on
                    talking to clients.
                  </p>
                  <h4>What&rsquo;s inside</h4>
                  <ul className="inside">
                    <li>
                      <strong>10 lectures</strong>{" "}
                      <span className="publication-note">
                        on introductions, HR answers, networking and referrals
                      </span>
                    </li>
                    <li>
                      <strong>Practice tasks</strong> you record and check: a
                      self-introduction, a mock HR answer, and a cold referral
                      message
                    </li>
                    <li>
                      <strong>AI mock HR interview setup:</strong> a
                      step-by-step guide plus ready prompts for a free AI tool
                    </li>
                    <li>
                      <strong>Internship interview tips</strong>
                    </li>
                    <li>
                      <strong>Important tips</strong>{" "}
                      <span className="publication-note">
                        for interview preparation
                      </span>
                    </li>
                    <li>
                      <strong>PDF hacks</strong>{" "}
                      <span className="publication-note">
                        for sharing application documents
                      </span>
                    </li>
                  </ul>
                  <div className="tile-actions">
                    <a
                      className="button button--buy"
                      href="/checkout?product=communication"
                    >
                      Buy for ₹499
                    </a>
                    <a
                      className="button button--quiet"
                      href="/checkout?product=pair"
                    >
                      Add Placement Decoded: both for ₹899
                    </a>
                  </div>
                  <p className="tile-nudge">
                    Already bought another course? Sign in for your ₹200
                    discount and pay ₹299.
                  </p>
                </div>
              </article>

              <article
                className={tile === 3 ? "tile is-open" : "tile"}
                id="video-editing"
              >
                <h3 className="tile-heading">
                  <button
                    className="tile-toggle"
                    type="button"
                    aria-expanded={tile === 3}
                    onClick={() => (tile === 3) ? choose(0) : choose(3)}
                    aria-controls="tile-3-body"
                    id="tile-3-btn"
                  >
                    <span className="tile-tag">Create</span>
                    <span className="tile-name">
                      Video Editing + Content Creation
                    </span>
                    <span className="tile-sub">
                      Finish with a 5-reel portfolio
                    </span>
                    <span className="tile-price">
                      <span className="amount">₹599</span>
                    </span>
                    <span className="tile-meta">One-time</span>
                    <span className="tile-cue">See what&rsquo;s inside</span>
                    <span className="tile-plus" aria-hidden="true"></span>
                  </button>
                </h3>
                <div
                  className="tile-body"
                  id="tile-3-body"
                  role="region"
                  aria-labelledby="tile-3-btn"
                  hidden={tile !== 3}
                >
                  <p className="tile-job">
                    For editing videos and creating content. You finish with a{" "}
                    <strong>5-reel portfolio</strong>.
                  </p>
                  <h4>What&rsquo;s inside</h4>
                  <ul className="inside">
                    <li>
                      <span className="publication-note">
                        Editing fundamentals and reel assembly
                      </span>
                    </li>
                    <li>
                      <span className="publication-note">
                        Planning, shooting and publishing short-form content
                      </span>
                    </li>
                    <li>
                      <strong>₹200 off</strong> Communication &amp; Networking
                    </li>
                  </ul>
                  <div className="demo-slot demo-slot--short">
                    <span className="publication-note">
                      Client edit case study · awaiting publication
                    </span>
                  </div>
                  <div className="tile-actions">
                    <a
                      className="button button--buy"
                      href="/checkout?product=video"
                    >
                      Buy for ₹599
                    </a>
                    <a className="button button--quiet" href="#bundles">
                      Get all three for ₹1,299
                    </a>
                  </div>
                  <p className="tile-nudge">
                    All three courses cost ₹598 less as a bundle than at regular
                    prices.
                  </p>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section
          id="bundles"
          className="bundles band-dark"
          aria-labelledby="bundles-title"
        >
          <div className="wrap">
            <div className="section-head reveal">
              <p className="eyebrow">Bundles</p>
              <h2 id="bundles-title" className="headline">
                Bundle up.
                <br />
                Save up to ₹598.
              </h2>
              <p className="section-sub">
                Most students need more than one course. Get them together: one
                checkout, one price, and less than you&rsquo;d pay one by one.
              </p>
            </div>

            <div className="bundle-grid reveal" style={{ "--d": ".06s" }}>
              <article className="bundle bundle--lead">
                <p className="bundle-flag">Best value</p>
                <h3 className="bundle-name">All three courses</h3>
                <ul className="bundle-includes">
                  <li>Placement Decoded</li>
                  <li>Communication &amp; Networking</li>
                  <li>Video Editing + Content Creation</li>
                </ul>
                <div className="bundle-maths">
                  <p className="bundle-was">
                    Separately <s aria-label="1,897 rupees">₹1,897</s>
                  </p>
                  <p className="bundle-price">
                    <span className="amount">₹1,299</span>
                  </p>
                  <p className="bundle-save">
                    You save ₹598 &middot; about ₹433 a course
                  </p>
                </div>

                <a
                  className="button button--buy button--full button--big"
                  href="/checkout?product=all"
                >
                  Get all three for ₹1,299
                </a>
              </article>

              <article className="bundle">
                <p className="bundle-flag bundle-flag--quiet">
                  For placement season
                </p>
                <h3 className="bundle-name">
                  Placement Decoded + Communication
                </h3>
                <ul className="bundle-includes">
                  <li>Placement Decoded</li>
                  <li>Communication &amp; Networking</li>
                </ul>
                <div className="bundle-maths">
                  <p className="bundle-was">
                    Separately <s aria-label="1,298 rupees">₹1,298</s>
                  </p>
                  <p className="bundle-price">
                    <span className="amount">₹899</span>
                  </p>
                  <p className="bundle-save">
                    You save ₹399 &middot; under ₹450 a course
                  </p>
                </div>
                <a
                  className="button button--buy button--full"
                  href="/checkout?product=pair"
                >
                  Get both for ₹899
                </a>
              </article>
            </div>

            <ul className="assurances reveal">
              <li>One checkout</li>
              <li>Pay by UPI or card</li>
              <li>Self-paced, start any time</li>
              <li>
                <a href="#faq">Refund policy</a>
              </li>
            </ul>
            <p className="fine reveal">
              Savings are against each course&rsquo;s regular price.
            </p>

            <div className="coupon reveal">
              <h3 className="coupon-title">Bought one already?</h3>
              <p>
                After checkout your account gets{" "}
                <strong>₹200 off Communication &amp; Networking</strong> (₹499
                &rarr; ₹299). It works for 7 days.
              </p>
            </div>
          </div>
        </section>

        <section
          id="interviews"
          className="interviews"
          aria-labelledby="interviews-title"
        >
          <div className="wrap">
            <div className="section-head reveal">
              <p className="eyebrow">The 10 interviews</p>
              <h2 id="interviews-title" className="headline">
                Learn from the people who cracked it.
              </h2>

              <p className="section-sub">
                Interview profiles appear here after verification and consent.
              </p>
            </div>

            <People />
            <p className="fine reveal">
              LPA = lakhs per annum, the yearly salary in lakhs of rupees.
            </p>
          </div>
        </section>

        <section
          id="cohort"
          className="cohort band-dark"
          aria-labelledby="cohort-title"
        >
          <div className="wrap">
            <div className="cohort-panel reveal">
              <p className="eyebrow">Project Beta cohort</p>
              <h2 id="cohort-title" className="headline headline--small">
                The live step after the courses.
              </h2>
              <ul className="cohort-list">
                <li>Live sessions</li>
                <li>Review calls</li>
                <li>
                  <span className="publication-note">
                    Top-3 hiring track · details to follow
                  </span>
                </li>
              </ul>
              <p className="cohort-price">
                <span className="amount">From ₹1,999</span>
              </p>
              <p className="cohort-meta">
                Course buyers get first access. Starts{" "}
                <span className="publication-note">
                  when the next batch is announced
                </span>
                .
              </p>

              <a className="button button--buy" href="/waitlist">
                Join the waitlist
              </a>
            </div>
          </div>
        </section>

        <section id="about" className="about" aria-labelledby="about-title">
          <div className="wrap wrap--narrow reveal">
            <p className="eyebrow">Who made this</p>
            <h2 id="about-title" className="headline headline--small">
              We studied what worked.
            </h2>
            <p className="about-text">
              We&rsquo;re two mechanical engineering students. We don&rsquo;t
              claim to be software engineers. We sat down with 10 people who
              cracked high-package software placements, studied what they did,
              and built the courses around it.
            </p>
          </div>
        </section>

        <section id="faq" className="faq" aria-labelledby="faq-title">
          <div className="wrap wrap--narrow">
            <div className="section-head reveal">
              <p className="eyebrow">FAQ</p>
              <h2 id="faq-title" className="headline headline--small">
                Questions, answered.
              </h2>
            </div>

            <div className="faq-list reveal" style={{ "--d": ".06s" }}>
              <details>
                <summary>Will this get me placed?</summary>
                <p>
                  No course can promise a job or a package, and we don&rsquo;t.
                  You get the skills and a system that worked for others, and
                  the practice to use them.
                </p>
              </details>
              <details>
                <summary>What exactly is the AI mock interview setup?</summary>
                <p>
                  A step-by-step guide plus ready prompts you paste into a free
                  AI tool, so it interviews you. It isn&rsquo;t separate
                  software. Placement Decoded covers technical interviews;
                  Communication &amp; Networking covers the HR round.
                </p>
              </details>
              <details>
                <summary>Should I buy one course or a bundle?</summary>
                <p>
                  If placements are close, most students need both Placement
                  Decoded and Communication &amp; Networking: the bundle is ₹899
                  instead of ₹1,298. If you also want to edit and create
                  content, all three are ₹1,299 instead of ₹1,897.
                </p>
              </details>
              <details>
                <summary>How does the ₹200 discount work?</summary>
                <p>
                  Buy any course and your account gets ₹200 off Communication
                  &amp; Networking, bringing it to ₹299. The discount works for
                  7 days after your purchase.
                </p>
              </details>
              <details>
                <summary>What&rsquo;s the refund policy?</summary>
                <p>
                  {process.env.NEXT_PUBLIC_REFUND_URL ? (
                    <a href={process.env.NEXT_PUBLIC_REFUND_URL}>
                      Read the refund policy
                    </a>
                  ) : (
                    <a href="/contact">Ask about refunds before enrolling.</a>
                  )}
                </p>
              </details>
              <details>
                <summary>How do I pay?</summary>
                <p>
                  UPI or card, through{" "}
                  <span className="publication-note">Razorpay</span>.{" "}
                  <span className="publication-note">
                    Access details are provided before enrolment.
                  </span>
                </p>
              </details>
              <details>
                <summary>What do OT, HR round and LPA mean?</summary>
                <dl className="terms">
                  <dt>OT, online test</dt>
                  <dd>
                    The first screening test companies run in placements:
                    aptitude, reasoning, sometimes coding.
                  </dd>
                  <dt>HR round</dt>
                  <dd>
                    The non-technical interview: your background, attitude and
                    communication.
                  </dd>
                  <dt>LPA, lakhs per annum</dt>
                  <dd>
                    Yearly salary in lakhs of rupees. Placement packages are
                    quoted this way.
                  </dd>
                </dl>
              </details>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer band-dark">
        <p className="footer-name">Project Beta</p>
        <p>
          Placement Decoded &middot; Communication &amp; Networking &middot;
          Video Editing + Content Creation
        </p>
        <p className="footer-meta">
          <a href="/contact">Contact</a>
          <a href="#faq">Refund policy</a>
          <a href="#top">Back to top</a>
        </p>
        <p className="footer-copy">&copy; 2026 Project Beta</p>
      </footer>
    </>
  );
}
