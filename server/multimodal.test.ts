import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  detectSpeechLanguage,
  shouldAutoEnableSearch,
  shouldAutoEnableTts,
  shouldTranscribeAudio,
  stripMarkdownForSpeech,
} from './ai.ts';
import {
  inferExtFromMime,
  normalizeSafeMimeType,
  resolveMediaFile,
  saveMediaBuffer,
} from './media.ts';

describe('multimodal intent detection', () => {
  it('auto-enables Google Search grounding for fresh/live queries', () => {
    assert.equal(shouldAutoEnableSearch('Berita teknologi terbaru hari ini'), true);
    assert.equal(shouldAutoEnableSearch('Berapa harga Bitcoin sekarang?'), true);
    assert.equal(shouldAutoEnableSearch('What is the latest news in 2026?'), true);
    assert.equal(shouldAutoEnableSearch('who won the match today?'), true);
    assert.equal(shouldAutoEnableSearch('Jelaskan perbedaan TCP dan UDP'), false);
    assert.equal(shouldAutoEnableSearch('Write a Fibonacci function in Python'), false);
    assert.equal(shouldAutoEnableSearch('   '), false);
  });

  it('auto-enables TTS synthesis only when user explicitly asks for speech/audio output', () => {
    assert.equal(shouldAutoEnableTts('Tolong bacakan penjelasan ini'), true);
    assert.equal(shouldAutoEnableTts('Ubah ke audio dong'), true);
    assert.equal(shouldAutoEnableTts('Please read this aloud'), true);
    assert.equal(shouldAutoEnableTts('Convert to audio using TTS'), true);
    assert.equal(shouldAutoEnableTts('Apa itu fotosintesis?'), false);
  });

  it('triggers audio transcription when audio has no prompt or explicit transcription request', () => {
    assert.equal(shouldTranscribeAudio('', true), true);
    assert.equal(shouldTranscribeAudio('Tolong transkrip rekaman ini', true), true);
    assert.equal(shouldTranscribeAudio('Transcribe this audio', true), true);
    assert.equal(shouldTranscribeAudio('Jelaskan nada musik di lagu ini', true), false);
    assert.equal(shouldTranscribeAudio('Transcribe this audio', false), false);
  });

  it('strips Markdown fences and formatting for clean spoken TTS output', () => {
    const raw =
      '<thinking>hidden thought</thinking>\n# Judul\nIni **teks penting** dengan `kode`.\n```js\nconsole.log(1)\n```\nLihat [dokumentasi](https://example.com).';
    const spoken = stripMarkdownForSpeech(raw);
    assert.equal(spoken.includes('hidden thought'), false);
    assert.equal(spoken.includes('console.log'), false);
    assert.equal(spoken.includes('teks penting'), true);
    assert.equal(spoken.includes('dokumentasi'), true);
    assert.equal(spoken.includes('https://'), false);
  });

  it('detects Indonesian vs English speech language', () => {
    assert.equal(
      detectSpeechLanguage('Ini adalah penjelasan yang sangat lengkap untuk kamu.'),
      'id-ID',
    );
    assert.equal(
      detectSpeechLanguage('Here is a concise summary of the latest release notes.'),
      'en-US',
    );
  });
});

describe('media storage helper', () => {
  it('normalizes MIME types and infers safe extensions', () => {
    assert.equal(normalizeSafeMimeType('image/jpg'), 'image/jpeg');
    assert.equal(normalizeSafeMimeType('audio/webm;codecs=opus'), 'audio/webm');
    assert.equal(normalizeSafeMimeType('application/x-executable'), '');
    assert.equal(inferExtFromMime('audio/wav', 'audio'), 'wav');
    assert.equal(inferExtFromMime('video/quicktime', 'video'), 'mov');
    assert.equal(inferExtFromMime('unknown/type', 'image'), 'png');
  });

  it('persists and resolves media safely while rejecting path traversal', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-hub-media-test-'));
    try {
      const payload = Buffer.from('fake-wav-bytes');
      const saved = saveMediaBuffer(payload, 'audio/wav', 'speech.wav', 'audio', tmpDir);

      assert.ok(saved.id);
      assert.equal(saved.url, `/api/media/${saved.id}`);
      assert.equal(saved.mimeType, 'audio/wav');

      const resolved = resolveMediaFile(saved.id!, tmpDir);
      assert.ok(resolved);
      assert.equal(resolved!.mimeType, 'audio/wav');
      assert.deepEqual(fs.readFileSync(resolved!.filePath), payload);

      // Path traversal and invalid IDs must always return null
      assert.equal(resolveMediaFile('../server.ts', tmpDir), null);
      assert.equal(resolveMediaFile('../../etc/passwd', tmpDir), null);
      assert.equal(resolveMediaFile('not-a-uuid', tmpDir), null);
      assert.equal(resolveMediaFile('00000000-0000-0000-0000-000000000000', tmpDir), null);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
