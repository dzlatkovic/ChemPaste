// Link codec: turns a Ketcher drawing into a URL fragment and back.
//
// Fragment formats (the prefix before the first "." is the format id):
//   #k1.<base64url>  KET JSON, coordinates rounded, raw-deflate with preset dictionary v1
//   #s.<smiles>      plain (URL-encoded) SMILES / reaction SMILES, handy for hand-written links
//
// Never change what an existing format id means: old links must keep opening.
// To improve compression later (new dictionary, other algorithm), add "k2" and keep "k1".

import { deflateSync, inflateSync, strToU8, strFromU8 } from 'fflate';
import { DICT_V1 } from './dict.js';

const DICT1 = strToU8(DICT_V1);

// Round every number in the KET tree to `decimals` places. Ketcher writes
// coordinates as full float32 noise (e.g. -2.500000476837158); 3 decimals is
// far below anything visible and shrinks links by ~40%.
export function quantizeKet(ketText, decimals = 3) {
  const f = 10 ** decimals;
  const walk = (o) => {
    if (typeof o === 'number') {
      const v = Math.round(o * f) / f;
      return Object.is(v, -0) ? 0 : v;
    }
    if (Array.isArray(o)) return o.map(walk);
    if (o && typeof o === 'object') {
      const out = {};
      for (const k of Object.keys(o)) out[k] = walk(o[k]);
      return out;
    }
    return o;
  };
  return JSON.stringify(walk(JSON.parse(ketText)));
}

function toB64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodeKet(ketText) {
  const packed = deflateSync(strToU8(quantizeKet(ketText)), { level: 9, dictionary: DICT1 });
  return 'k1.' + toB64url(packed);
}

export function encodeSmiles(smiles) {
  return 's.' + encodeURIComponent(smiles).replace(/%2F/g, '/').replace(/%40/g, '@');
}

// Returns { format: 'ket' | 'smiles', data: string } or throws.
export function decodeFragment(fragment) {
  const frag = fragment.replace(/^#/, '');
  const dot = frag.indexOf('.');
  if (dot < 0) throw new Error('Not a structure link');
  const id = frag.slice(0, dot);
  const body = frag.slice(dot + 1);
  switch (id) {
    case 'k1':
      return { format: 'ket', data: strFromU8(inflateSync(fromB64url(body), { dictionary: DICT1 })) };
    case 's':
      return { format: 'smiles', data: decodeURIComponent(body) };
    default:
      throw new Error(`Unknown link format "${id}" – this link may need a newer version of the app`);
  }
}
