import { z } from "zod";
import { namedViewerSchema } from "./auth.js";
import { clientSchema } from "./clients.js";
import { upvoteSummarySchema } from "./upvotes.js";

/** Where a Question came from. Every Question carries exactly one. */
export const provenances = ["original", "adapted", "inherited"] as const;
export const provenanceSchema = z.enum(provenances);
export type Provenance = z.infer<typeof provenanceSchema>;

/** Whether a Question is awaiting a Reviewer, in the bank, or refused (ADR-0013). */
export const publicationStates = ["pending", "published", "rejected"] as const;
export const publicationStateSchema = z.enum(publicationStates);
export type PublicationState = z.infer<typeof publicationStateSchema>;

/**
 * The Category vocabulary, closed here rather than read from the `categories` table, so
 * that a Tag naming a Category that does not exist is refused at the edge before
 * business logic runs (ADR-0024). Tag values stay rows.
 */
export const categoryNames = ["technology", "seniority", "question-type"] as const;
export const categoryNameSchema = z.enum(categoryNames);
export type CategoryName = z.infer<typeof categoryNameSchema>;

/** A Category as a client builds its filter from one: the spelling a request writes, the
 * name a person reads, and every Tag value it holds. */
export const categoryWithTagsSchema = z
  .object({ name: categoryNameSchema, displayName: z.string(), tags: z.array(z.string()) })
  .strict();
export type CategoryWithTags = z.infer<typeof categoryWithTagsSchema>;

export const categoryListResponseSchema = z
  .object({ categories: z.array(categoryWithTagsSchema) })
  .strict();
export type CategoryListResponse = z.infer<typeof categoryListResponseSchema>;

/** A Tag value as a request writes one, trimmed before it is measured. */
const tagValueSchema = z.string().trim().min(1);

/** A Tag as a request and a response name one: its Category, and its value. */
export const questionTagSchema = z
  .object({ category: categoryNameSchema, tag: tagValueSchema })
  .strict();
export type QuestionTag = z.infer<typeof questionTagSchema>;

/** Each Tag a refused request named that does not exist, written `category/tag`, which
 * only the database can tell (ADR-0024). */
export const unknownTagsSchema = z.object({ tags: z.array(z.string()).min(1) }).strict();
export type UnknownTags = z.infer<typeof unknownTagsSchema>;

/** A Question as every response describes one. */
export const questionSchema = z
  .object({
    id: z.uuid(),
    text: z.string(),
    answerNotes: z.string(),
    authorId: z.uuid(),
    /** Ordered by name, so the same Question always reads the same way; empty for none. */
    clients: z.array(clientSchema),
    publicationState: publicationStateSchema,
    /** Why it was Rejected, and null again once it is resubmitted or Published. */
    reason: z.string().nullable(),
    provenance: provenanceSchema,
    source: z.string().nullable(),
    tags: z.array(questionTagSchema),
    upvotes: upvoteSummarySchema,
    createdAt: z.iso.datetime(),
  })
  .strict();
export type Question = z.infer<typeof questionSchema>;

export const questionResponseSchema = z.object({ question: questionSchema }).strict();
export type QuestionResponse = z.infer<typeof questionResponseSchema>;

/**
 * What an Author submits. Text and Answer Notes are trimmed before they are measured,
 * so whitespace alone is empty; Provenance is required and closed, which is what makes
 * a missing or unknown one a refusal at the edge rather than a decision further in.
 */
export const addQuestionRequestSchema = z
  .object({
    text: z.string().trim().min(1),
    answerNotes: z.string().trim().min(1),
    provenance: provenanceSchema,
    source: z.string().trim().min(1).optional(),
    tags: z.array(questionTagSchema).default([]),
    /** The Clients that have asked it, where a repeated id counts once. */
    clientIds: z.array(z.uuid()).optional(),
    /** The Author's own word that a match detection found is wrong, which is the only
     * thing that stores a Question detection has refused once. */
    confirmedNotANearDuplicate: z.boolean().default(false),
  })
  .strict();
export type AddQuestionRequest = z.infer<typeof addQuestionRequestSchema>;

/**
 * What an edit names: the parts it leaves out stay as they are, and Tags and Clients are
 * replaced whole. Strict, so an edit reaching for the Publication State is refused at the
 * edge, because moving a Question between States is its own act (ADR-0013).
 */
export const editQuestionRequestSchema = z
  .object({
    text: z.string().trim().min(1).optional(),
    answerNotes: z.string().trim().min(1).optional(),
    tags: z.array(questionTagSchema).optional(),
    /** Every Client the Question names after the edit, where a repeated id counts once. */
    clientIds: z.array(z.uuid()).optional(),
    /** Optional rather than defaulted, so an edit's body holds only what it changes (ADR-0014). */
    confirmedNotANearDuplicate: z.boolean().optional(),
  })
  .strict()
  .refine(
    ({ text, answerNotes, tags, clientIds }) =>
      [text, answerNotes, tags, clientIds].some((named) => named !== undefined),
    { message: "An edit names at least one of text, answerNotes, tags or clientIds." },
  );
export type EditQuestionRequest = z.infer<typeof editQuestionRequestSchema>;

export const publishQuestionRequestSchema = z
  .object({
    /** The Reviewer's word that a Near-Duplicate found at publication is wrong (ADR-0014). */
    confirmedNotANearDuplicate: z.boolean().default(false),
  })
  .strict();
export type PublishQuestionRequest = z.infer<typeof publishQuestionRequestSchema>;

/** Required, because the reason is what the Author reads to put the Question right (ADR-0013). */
export const rejectQuestionRequestSchema = z
  .object({ reason: z.string().trim().min(1).max(2_000) })
  .strict();
export type RejectQuestionRequest = z.infer<typeof rejectQuestionRequestSchema>;

/** The same as Rejecting asks for, because a returned Question is Rejected and its Author
 * reads the reason the same way (ADR-0013). */
export const returnQuestionRequestSchema = rejectQuestionRequestSchema;
export type ReturnQuestionRequest = RejectQuestionRequest;

/**
 * How alike two Questions' text has to be before one counts as a Near-Duplicate of the
 * other, on the zero-to-one scale trigram similarity measures. Measured against the bank
 * rather than picked, and the measurements are in the README.
 */
export const nearDuplicateThreshold = 0.45;

/** The most Near-Duplicates a refused submission names. An Author judging a false positive
 * the closest few, and a longer list is a wall rather than help. */
export const mostNearDuplicatesNamed = 3;

/** How many of the closest Questions by letters get the word check, so that the check
 * throwing out the closest few cannot hide a real match further down (ADR-0054). */
export const nearDuplicateCandidates = 20;

/**
 * Words that say how a Question is asked and never what it is about, so they never decide a
 * Near-Duplicate (ADR-0054). Written as the roots Postgres's `english` setting cuts words
 * down to, since those are what get compared. A word that might name a subject stays out,
 * because dropping it would refuse Questions on different subjects.
 */
export const askingWords = [
  "explain", "explan",
  "describ", "descript",
  "defin", "definit",
  "differ", "differenti", "distinguish",
  "compar", "comparison", "contrast", "versus", "vs",
  "mean", "tell", "give", "exampl", "walk",
  "elabor", "outlin", "illustr",
] as const;

/**
 * A Question a submission closely resembles, and how closely. The text is safe to send:
 * detection only ever looks at Questions the submitting Viewer can already read (ADR-0007).
 */
export const nearDuplicateSchema = z
  .object({
    questionId: z.uuid(),
    text: z.string(),
    similarity: z.number().min(0).max(1),
  })
  .strict();
export type NearDuplicate = z.infer<typeof nearDuplicateSchema>;

/** What a refused submission carries in its error details, so an Author can read what
 * their Question was judged against without a second request. */
export const nearDuplicatesFoundSchema = z
  .object({ nearDuplicates: z.array(nearDuplicateSchema).min(1) })
  .strict();
export type NearDuplicatesFound = z.infer<typeof nearDuplicatesFoundSchema>;

/** The page a request gets when it asks for no particular size. */
export const defaultQuestionPageSize = 50;

/** The most a caller may ask for at once. A request above it is refused rather than
 * shrunk, because a page that is silently not the one you asked for is worse than a
 * refusal you can read. */
export const maxQuestionPageSize = 100;

/** Long enough for anything a person types and short enough that nobody sends a
 * document. A request above it is refused, for the reason a page above the cap is. */
export const maxKeywordsLength = 200;

/** A Category names its Tag values by repeating the parameter, so one value and several
 * arrive in different shapes and both mean the same thing. */
const tagValuesSchema = z
  .union([tagValueSchema, z.array(tagValueSchema).min(1)])
  .transform((named) => (Array.isArray(named) ? named : [named]));

/** Repeated like a Tag value, and checked here only for its shape, since only the database
 * knows which ids are Clients. */
const clientIdsSchema = z
  .union([z.uuid(), z.array(z.uuid()).min(1)])
  .transform((named) => (Array.isArray(named) ? named : [named]));

/** One optional parameter per Category, built from the closed list so that a Category
 * added to it is filterable without a second edit here (ADR-0024). */
const tagValuesPerCategory = Object.fromEntries(
  categoryNames.map((name) => [name, tagValuesSchema.optional()]),
) as Record<CategoryName, z.ZodOptional<typeof tagValuesSchema>>;

const pageFields = {
  limit: z.coerce
    .number()
    .int()
    .positive()
    .max(maxQuestionPageSize)
    .default(defaultQuestionPageSize),
  offset: z.coerce.number().int().min(0).default(0),
};

/** Strict, so a Tag or keywords sent to the Pending queue or an Author's own list are
 * refused rather than quietly ignored. */
export const questionPageRequestSchema = z.object(pageFields).strict();
export type QuestionPageRequest = z.infer<typeof questionPageRequestSchema>;

/**
 * The filter as a URL carries it: `?technology=typescript&technology=react&seniority=senior`,
 * with `&client=<id>` to filter by Client and `&keywords=cache` to search as well. Repeats
 * within one parameter are the OR and separate parameters are the AND, so the URL says what
 * the rule is. Strict, which is what
 * refuses an unknown Category at the edge with no database lookup (ADR-0025).
 */
export const listQuestionsRequestSchema = z
  .object({
    ...tagValuesPerCategory,
    /** A Question naming any one of these, and matching each Category too (ADR-0025). */
    client: clientIdsSchema.optional(),
    /** Absent and empty mean the same thing, so `?keywords=` alone asks for the whole
     * bank rather than for nothing. */
    keywords: z
      .string()
      .trim()
      .max(maxKeywordsLength)
      .optional()
      .transform((typed) => (typed === "" ? undefined : typed)),
    ...pageFields,
  })
  .strict();
export type ListQuestionsRequest = z.infer<typeof listQuestionsRequestSchema>;

/** The page, and the page it is. A caller that named no `limit` cannot otherwise tell
 * which one it got. */
export const questionListResponseSchema = z
  .object({
    questions: z.array(questionSchema),
    limit: z.number().int().positive(),
    offset: z.number().int().min(0),
  })
  .strict();
export type QuestionListResponse = z.infer<typeof questionListResponseSchema>;

/** No paging, because the list is short and worked out again on every request. */
export const relatedQuestionsResponseSchema = z
  .object({ questions: z.array(questionSchema) })
  .strict();
export type RelatedQuestionsResponse = z.infer<typeof relatedQuestionsResponseSchema>;

/** A Question as the Pending queue lists one. No other response names who wrote it, and only
 * a Reviewer reads the queue (ADR-0049). */
export const pendingQuestionSchema = questionSchema.extend({ author: namedViewerSchema }).strict();
export type PendingQuestion = z.infer<typeof pendingQuestionSchema>;

export const pendingQuestionListResponseSchema = questionListResponseSchema
  .extend({ questions: z.array(pendingQuestionSchema) })
  .strict();
export type PendingQuestionListResponse = z.infer<typeof pendingQuestionListResponseSchema>;
