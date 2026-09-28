// swift scripts/pdf-page-text.swift <pdf> <page>  (1-based): the page's text layer.
import PDFKit
let a = CommandLine.arguments
let doc = PDFDocument(url: URL(fileURLWithPath: a[1]))!
print(doc.page(at: (Int(a[2]) ?? 1) - 1)?.string ?? "")
