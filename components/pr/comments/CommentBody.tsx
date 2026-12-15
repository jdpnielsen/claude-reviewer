import MarkdownContent from '../../shared/markdown/MarkdownContent';
import SuggestionBlock from './SuggestionBlock';
import { parseComment } from '@/lib/suggestions';

// A comment's or a reply's text: markdown prose, with any ```suggestion
// fences rendered as SuggestionBlocks.
export default function CommentBody({
  content,
  filePath,
  className,
}: {
  content: string;
  // The commented file, for the suggestion's highlighting.
  filePath: string;
  className: string;
}) {
  return (
    <>
      {parseComment(content).map((segment, i) =>
        segment.type === 'prose' ? (
          <MarkdownContent key={i} className={className} githubRefs>
            {segment.text}
          </MarkdownContent>
        ) : (
          <SuggestionBlock key={i} lines={segment.lines} filePath={filePath} />
        ),
      )}
    </>
  );
}
