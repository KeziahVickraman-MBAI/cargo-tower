/**
 * Use case 5: Document and process AI.
 * Server component: imports precomputed JSON (from analytics/documents.py)
 * and passes it to the interactive client component.
 */
import type { Metadata } from "next";
import data from "@/public/data/documents.json";
import DocumentsPage from "@/components/documents/DocumentsPage";
import type { DocumentsData } from "@/lib/types-documents";

export const metadata: Metadata = { title: "Document AI · Cargo Control Tower" };

export default function Page() {
  return <DocumentsPage data={data as unknown as DocumentsData} />;
}
