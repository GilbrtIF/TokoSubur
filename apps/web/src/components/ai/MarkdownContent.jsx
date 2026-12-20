import PropTypes from 'prop-types';

function renderInline(text) {
  const tokens = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match;
  let key = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push(
        <strong key={`b-${key++}`} className="font-semibold text-gray-900">
          {raw.slice(2, -2)}
        </strong>,
      );
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code
          key={`c-${key++}`}
          className="rounded bg-[#F3F2EE] px-1.5 py-0.5 font-mono text-[11px] font-medium text-gray-900"
        >
          {raw.slice(1, -1)}
        </code>,
      );
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push(
        <em key={`i-${key++}`} className="italic text-gray-600">
          {raw.slice(1, -1)}
        </em>,
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }

  return tokens;
}

function parseTableRow(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line) {
  return /^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(line.trim());
}

function MarkdownContent({ content }) {
  const lines = String(content || '').split(/\r?\n/);
  const blocks = [];
  let idx = 0;

  while (idx < lines.length) {
    const line = lines[idx];
    const trimmed = line.trim();

    if (!trimmed) {
      idx += 1;
      continue;
    }

    // Markdown table
    if (
      trimmed.startsWith('|') &&
      idx + 1 < lines.length &&
      isTableSeparator(lines[idx + 1])
    ) {
      const headers = parseTableRow(line);
      idx += 2;
      const rows = [];
      while (idx < lines.length && lines[idx].trim().startsWith('|')) {
        rows.push(parseTableRow(lines[idx]));
        idx += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Bullet list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items = [];
      while (idx < lines.length && /^[-*•]\s+/.test(lines[idx].trim())) {
        items.push(lines[idx].trim().replace(/^[-*•]\s+/, ''));
        idx += 1;
      }
      blocks.push({ type: 'list', items });
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines = [];
    while (
      idx < lines.length &&
      lines[idx].trim() &&
      !lines[idx].trim().startsWith('|') &&
      !/^[-*•]\s+/.test(lines[idx].trim())
    ) {
      paraLines.push(lines[idx].trim());
      idx += 1;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
  }

  return (
    <div className="min-w-0 space-y-2.5 text-sm leading-relaxed text-gray-800 [overflow-wrap:anywhere] sm:text-[13px]">
      {blocks.map((block, bIdx) => {
        if (block.type === 'paragraph') {
          return <p key={bIdx}>{renderInline(block.text)}</p>;
        }

        if (block.type === 'list') {
          return (
            <ul key={bIdx} className="space-y-1.5 pl-4">
              {block.items.map((item, iIdx) => (
                <li key={iIdx} className="list-disc marker:text-gray-400">
                  {renderInline(item)}
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'table') {
          return (
            <div
              key={bIdx}
              tabIndex={0}
              role="region"
              aria-label="Tabel jawaban AI, geser untuk melihat semua kolom"
              className="max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-[#ECEBE7] bg-[#FAF9F6] focus-visible:outline-2 focus-visible:outline-black"
            >
              <table className="min-w-full border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-[#ECEBE7] bg-[#F3F2EE] text-[10px] font-bold uppercase tracking-wider text-gray-600">
                    {block.headers.map((header, hIdx) => (
                      <th key={hIdx} className="whitespace-nowrap px-3 py-2">
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEBE7] bg-white">
                  {block.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-[#FAF9F6]">
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className="whitespace-nowrap px-3 py-2 text-gray-800"
                        >
                          {renderInline(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
}

MarkdownContent.propTypes = {
  content: PropTypes.string.isRequired,
};

export default MarkdownContent;
