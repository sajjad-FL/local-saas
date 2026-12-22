// Copied from QEVION/lib/barcodeEncode.ts (compiled to JS). Change both together.
/**
 * Scanner-ready barcode patterns. Returns a string of modules ('1' = bar, '0' = space),
 * without quiet zones, or null when the code can't be drawn.
 *   13 digits  EAN-13
 *   12 digits  UPC-A (drawn as EAN-13 with a leading 0, which is the same symbol)
 *    8 digits  EAN-8
 *   10, 14     ITF (ITF-14 for 14 digits)
 */
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = L.map((code) => code.replace(/[01]/g, (bit) => (bit === '1' ? '0' : '1')));
// Which of the left six digits use the G set, by the first digit of an EAN-13.
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
// Interleaved 2 of 5: N = narrow, W = wide.
const ITF = ['NNWWN', 'WNNNW', 'NWNNW', 'WWNNN', 'NNWNW', 'WNWNN', 'NWWNN', 'NNNWW', 'WNNWN', 'NWNWN'];
const WIDE = 3;
/** GS1 mod-10 check digit for the digits before it. */
export function gs1CheckDigit(body) {
    let sum = 0;
    for (let i = 0; i < body.length; i += 1) {
        const weight = (body.length - i) % 2 === 1 ? 3 : 1; // rightmost digit of the body weighs 3
        sum += Number(body[i]) * weight;
    }
    return (10 - (sum % 10)) % 10;
}
/** True when the last digit is the right GS1 check digit (EAN/UPC/ITF-14). */
export function hasValidCheckDigit(code) {
    if (!/^\d{8,14}$/.test(code))
        return false;
    return gs1CheckDigit(code.slice(0, -1)) === Number(code[code.length - 1]);
}
export function barcodeKind(code) {
    if (!/^\d+$/.test(code))
        return null;
    switch (code.length) {
        case 13:
            return 'EAN-13';
        case 12:
            return 'UPC-A';
        case 8:
            return 'EAN-8';
        case 14:
            return 'ITF-14';
        case 10:
            return 'ITF';
        default:
            return null;
    }
}
function ean13(code) {
    const first = Number(code[0]);
    let out = '101';
    for (let i = 1; i <= 6; i += 1) {
        const d = Number(code[i]);
        out += PARITY[first][i - 1] === 'L' ? L[d] : G[d];
    }
    out += '01010';
    for (let i = 7; i <= 12; i += 1)
        out += R[Number(code[i])];
    return `${out}101`;
}
function ean8(code) {
    let out = '101';
    for (let i = 0; i < 4; i += 1)
        out += L[Number(code[i])];
    out += '01010';
    for (let i = 4; i < 8; i += 1)
        out += R[Number(code[i])];
    return `${out}101`;
}
function itf(code) {
    const width = (w) => (w === 'W' ? WIDE : 1);
    let out = '1010'; // start: narrow bar, space, bar, space
    for (let i = 0; i < code.length; i += 2) {
        const bars = ITF[Number(code[i])];
        const spaces = ITF[Number(code[i + 1])];
        for (let k = 0; k < 5; k += 1) {
            out += '1'.repeat(width(bars[k])) + '0'.repeat(width(spaces[k]));
        }
    }
    return `${out}${'1'.repeat(WIDE)}01`; // stop: wide bar, narrow space, narrow bar
}
export function encodeBarcode(raw) {
    const code = raw.replace(/\D/g, '');
    const kind = barcodeKind(code);
    if (!kind)
        return null;
    if (kind === 'EAN-13')
        return { modules: ean13(code), kind };
    if (kind === 'UPC-A')
        return { modules: ean13(`0${code}`), kind };
    if (kind === 'EAN-8')
        return { modules: ean8(code), kind };
    return { modules: itf(code), kind };
}
/**
 * A new EAN-13 for a shop's own product. Prefix 2 is GS1's in-store range, so a made-up
 * code can't clash with a real product's barcode (890… is GS1 India's, for registered brands).
 */
export function generateInStoreEan13() {
    let body = '20';
    for (let i = 0; i < 10; i += 1)
        body += Math.floor(Math.random() * 10);
    return `${body}${gs1CheckDigit(body)}`;
}
