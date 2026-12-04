import Link from "next/link";

export default function RangeTabs({
  basePath,
  current,
  options,
  paramName = "range",
  extraQuery,
}: {
  basePath: string;
  current: string;
  options: { value: string; label: string }[];
  paramName?: string;
  /** Other query params to keep on every tab link, e.g. "from=2026-11-01&to=2026-11-30". */
  extraQuery?: string;
}) {
  return (
    <div className="tabs no-print">
      {options.map((opt) => (
        <Link
          key={opt.value}
          href={`${basePath}?${paramName}=${opt.value}${extraQuery ? `&${extraQuery}` : ""}`}
          className={`tab-btn ${current === opt.value ? "active" : ""}`}
        >
          {opt.label}
        </Link>
      ))}
    </div>
  );
}
