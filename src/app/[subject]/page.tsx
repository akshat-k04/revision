import { notFound } from "next/navigation";
import { getSubjects, getSubject } from "@/lib/content";
import { SubjectBody } from "@/components/subject-body";

export function generateStaticParams() {
  return getSubjects().map((s) => ({ subject: s.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ subject: string }> }) {
  const { subject: slug } = await params;
  const subject = getSubject(slug);
  return { title: subject?.title ?? "Subject", description: subject?.oneLiner };
}

export default async function SubjectPage({ params }: { params: Promise<{ subject: string }> }) {
  const { subject: slug } = await params;
  const subject = getSubject(slug);
  if (!subject) notFound();
  return <SubjectBody subject={subject} />;
}
