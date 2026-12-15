// Below a diff cut short at MAX_LINES_DEFAULT lines: shows the rest.
export default function ShowAllLinesButton({
  total,
  hidden,
  onClick,
}: {
  total: number;
  hidden: number;
  onClick: () => void;
}) {
  return (
    <div className="show-all-lines">
      <button onClick={onClick}>
        Show all {total} lines ({hidden} more)
      </button>
    </div>
  );
}
