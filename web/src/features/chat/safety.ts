export const MAX_BODY = 5000;
/** Length as the server counts it: code points of the trimmed body. */
export const bodyLength = (text: string) => [...text.trim()].length;
