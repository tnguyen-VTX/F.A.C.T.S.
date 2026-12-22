// Reads the PED Chart Line Listing: a CSV or a zip of CSVs from a byte stream, a piece at a time so the
// 280 MB never sits in memory, or one fund's Excel workbook. Only the funds asked for are kept (see pedListing.js).
import { Unzip, UnzipInflate } from 'fflate';
import * as XLSX from 'xlsx';
import { createPedParser } from './pedListing.js';

async function pump(stream, push) {
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    push(value);
  }
}

// A stream holding one CSV. Returns the parser's result: { kept, rows, funds, chartName }.
export async function readPedCsv(stream, funds) {
  const p = createPedParser(funds),
    dec = new TextDecoder();
  await pump(stream, (chunk) => p.push(dec.decode(chunk, { stream: true })));
  p.push(dec.decode());
  return p.finish();
}

// A stream holding a zip. Returns one result per CSV inside; entries that are not CSV files are skipped.
// onFile(name) is called as each CSV starts, so the screen can say what it is reading.
export async function readPedZip(stream, funds, onFile = () => {}) {
  const results = [];
  let failure = null;
  const uz = new Unzip((f) => {
    if (!/\.csv$/i.test(f.name)) return;
    onFile(f.name);
    const p = createPedParser(funds),
      dec = new TextDecoder();
    f.ondata = (err, chunk, final) => {
      if (err) {
        failure = err;
        return;
      }
      try {
        p.push(dec.decode(chunk, { stream: !final }));
        if (final) results.push(p.finish());
      } catch (e) {
        failure = e;
      }
    };
    f.start();
  });
  uz.register(UnzipInflate);
  await pump(stream, (chunk) => uz.push(chunk));
  uz.push(new Uint8Array(0), true);
  if (failure) throw failure;
  return results;
}

// An Excel workbook (.xlsx or .xls) of the listing, as OBMS or a person saved it: the first sheet that has the code columns.
// Cell text, numbers and hidden or filtered rows are all read (a hidden row is still part of the listing).
export async function readPedExcel(buffer, funds) {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  let failure = null;
  for (const name of wb.SheetNames) {
    const p = createPedParser(funds);
    try {
      p.rows(XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: true }));
      return p.finish();
    } catch (e) {
      failure ??= e;
    }
  }
  throw failure || new Error('That workbook has no sheets.');
}

const bytesOf = (file) =>
  file.arrayBuffer
    ? file.arrayBuffer()
    : new Promise((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(r.result);
        r.onerror = () => no(r.error);
        r.readAsArrayBuffer(file);
      });

// A File or Blob (name decides zip, Excel or CSV). Always returns a list of results, one per CSV or workbook read.
export async function readPedFile(file, funds, onFile) {
  if (/\.zip$/i.test(file.name)) return readPedZip(file.stream(), funds, onFile);
  onFile?.(file.name);
  if (/\.xlsx?$/i.test(file.name)) return [await readPedExcel(await bytesOf(file), funds)];
  return [await readPedCsv(file.stream(), funds)];
}
