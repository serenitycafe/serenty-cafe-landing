declare module "virtual:legal-docs" {
  export type LegalHeading = { level: number; id: string; text: string };
  export type LegalDocData = {
    slug: string;
    title: string;
    version: string;
    /** YYYY-MM-DD */
    updated: string;
    html: string;
    headings: LegalHeading[];
  };
  const docs: LegalDocData[];
  export default docs;
}

