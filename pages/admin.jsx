import { useRouter } from "next/router";
import Member, { Action, Empty, Heading } from "../components/Member";
import { AdminCourses, AdminTests, AdminDirectory } from "../components/Admin";

const sections = {
  courses: [
    "Course studio.",
    "Publish lessons and recordings to your course library.",
  ],
  tests: [
    "Practice tests.",
    "Prepare questions and release tests to Placement Decoded members.",
  ],
  users: ["Users.", "Find registered members and manage their course access."],
  purchases: [
    "Purchases.",
    "Review course ownership, payment references and manual grants.",
  ],
};
function Admin({ isAdmin }) {
  const { query } = useRouter();
  if (!isAdmin)
    return (
      <Empty title="Administrator access required">
        <Action href="/dashboard">Member dashboard</Action>
      </Empty>
    );
  const tab = Object.hasOwn(sections, query.tab) ? query.tab : "courses";
  return (
    <>
      <Heading label="Administration" title={sections[tab][0]}>
        {sections[tab][1]}
      </Heading>
      {tab === "courses" && <AdminCourses />}
      {tab === "tests" && <AdminTests />}
      {(tab === "users" || tab === "purchases") && (
        <AdminDirectory key={tab} buyers={tab === "purchases"} />
      )}
    </>
  );
}
export default function AdminPage() {
  return <Member page="admin" View={Admin} />;
}
