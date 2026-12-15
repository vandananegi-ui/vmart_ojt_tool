function csvCell(value) {
  let text = String(value ?? '')
  if (/^\s*[=+\-@]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function toCsv(rows, columns) {
  return [
    columns.map(({ label }) => csvCell(label)).join(','),
    ...rows.map((row) => columns.map(({ key }) => csvCell(row[key])).join(',')),
  ].join('\r\n')
}

export function downloadCsv(rows, columns, filename) {
  const blob = new Blob([`\uFEFF${toCsv(rows, columns)}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
