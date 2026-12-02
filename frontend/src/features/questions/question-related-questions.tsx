import {
  CompactQuestionCard,
  CompactQuestionCardsLoading,
} from "@/features/questions/compact-question-card";
import { useRelatedQuestions } from "@/features/questions/questions.queries";
import { UpvoteCount } from "@/features/questions/upvote-count";
import { ListNotLoaded } from "@/ui/list-not-loaded";

/** Hidden when there are none, since an empty section would only push the page down. */
export function QuestionRelatedQuestions({ questionId }: { questionId: string }) {
  const related = useRelatedQuestions(questionId);
  if (related.isSuccess && related.data.length === 0) return null;

  return (
    <section aria-labelledby="related-questions" className="flex flex-col gap-3">
      <h2 id="related-questions" className="text-lg font-[650]">
        Related Questions
      </h2>
      {related.isPending ? (
        <CompactQuestionCardsLoading label="Loading the Related Questions…" />
      ) : related.isError ? (
        <ListNotLoaded
          what="Related Questions"
          reason={related.error}
          onRetry={() => void related.refetch()}
        />
      ) : (
        <ul className="flex flex-col gap-3" aria-labelledby="related-questions">
          {related.data.map((question) => (
            <li key={question.id}>
              <CompactQuestionCard
                question={question}
                details={<UpvoteCount upvotes={question.upvotes} />}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
