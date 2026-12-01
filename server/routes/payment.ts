import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { config } from '../config.js';
import { addAudit, createPayment, listPayments, type PaymentRecord } from '../db.js';
import { requireUser } from '../auth.js';
import { cleanText, clientIp, newId } from '../security.js';
import { uploadLimiter } from '../limits.js';

const ALLOWED_PROOF = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'application/pdf']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.limits.maxProofBytes, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_PROOF.has(file.mimetype)) {
      cb(new Error('Proof must be a PNG, JPG, WebP image or a PDF.'));
      return;
    }
    cb(null, true);
  },
});

function extensionFor(mime: string): string {
  if (mime === 'application/pdf') return '.pdf';
  if (mime === 'image/png') return '.png';
  if (mime === 'image/webp') return '.webp';
  return '.jpg';
}

/** Payment reference shown to the customer and used in the WhatsApp message. */
export function paymentReference(userId: string): string {
  return `SRI-${userId.slice(-6).toUpperCase()}`;
}

export function paymentRouter(): Router {
  const router = Router();

  router.get('/instructions', (_req, res) => {
    res.json({
      priceCents: config.brand.priceCents,
      priceLabel: config.brand.priceLabel,
      currency: config.brand.currency,
      bank: config.brand.bank,
      whatsapp: config.brand.whatsappNumber,
      whatsappDisplay: config.brand.whatsappDisplay,
      instructions: [
        `Open your banking app and make an immediate payment or EFT of ${config.brand.priceLabel} to ${config.brand.bank.name}.`,
        `Use account number ${config.brand.bank.accountNumber}.`,
        'Use your full name or your unique payment reference as the payment reference.',
        'Take a screenshot or save the proof of payment.',
        'Upload the proof here, then send the WhatsApp confirmation so the owner can verify it.',
      ],
      securityNote:
        'Never share your banking PIN, password or OTP with anyone. S&R Intelligence AI only needs a proof-of-payment image.',
    });
  });

  router.post('/proof', requireUser, upload.single('proof'), (req, res) => {
    const user = req.auth!.user;
    const ip = clientIp(req);
    if (!uploadLimiter.take(`proof:${user.id}`)) {
      res.status(429).json({ error: 'Too many uploads. Please try again later.', code: 'RATE_LIMITED' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Attach a proof-of-payment image or PDF.', code: 'PROOF_REQUIRED' });
      return;
    }

    const id = newId('pay');
    const ext = extensionFor(req.file.mimetype);
    const filename = `${id}${ext}`;
    fs.mkdirSync(config.uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(config.uploadsDir, filename), req.file.buffer);

    const reference = cleanText(req.body?.reference, 60) || paymentReference(user.id);
    const note = cleanText(req.body?.note, 300);
    const record: PaymentRecord = {
      id,
      userId: user.id,
      reference,
      amountCents: config.brand.priceCents,
      bank: config.brand.bank.name,
      accountNumber: config.brand.bank.accountNumber,
      status: 'SUBMITTED',
      proofFile: filename,
      proofMime: req.file.mimetype,
      proofName: cleanText(req.file.originalname, 120),
      proofBytes: req.file.size,
      note,
      submittedAt: new Date().toISOString(),
      reviewedAt: null,
      reviewedBy: null,
      rejectionReason: null,
    };
    createPayment(record);
    addAudit({
      actorId: user.id,
      actorEmail: user.email,
      action: 'payment.submitted',
      target: id,
      detail: `Proof of payment uploaded (reference ${reference})`,
      ip,
    });

    res.status(201).json({
      payment: {
        id: record.id,
        reference: record.reference,
        status: record.status,
        submittedAt: record.submittedAt,
      },
      whatsappUrl: whatsappConfirmation({
        fullName: user.fullName,
        email: user.email,
        reference,
      }),
      message:
        'Proof received. Payment verification is performed by the owner; your lifetime licence is activated only after the payment is confirmed.',
    });
  });

  router.get('/mine', requireUser, (req, res) => {
    const payments = listPayments(req.auth!.user.id);
    res.json({
      payments: payments.map((p) => ({
        id: p.id,
        reference: p.reference,
        status: p.status,
        submittedAt: p.submittedAt,
        reviewedAt: p.reviewedAt,
        rejectionReason: p.rejectionReason,
        amountCents: p.amountCents,
        proofName: p.proofName,
      })),
    });
  });

  return router;
}

export function whatsappConfirmation(input: { fullName: string; email: string; reference: string }): string {
  const date = new Date().toISOString().slice(0, 10);
  const text = [
    `Hello, I have purchased S&R Intelligence AI Lifetime Access for ${config.brand.priceLabel}.`,
    '',
    `Full name: ${input.fullName}`,
    `Registered email: ${input.email}`,
    `Payment reference: ${input.reference}`,
    `Payment date: ${date}`,
    '',
    'Please verify my payment and issue my lifetime scanner license.',
  ].join('\n');
  return `https://wa.me/${config.brand.whatsappNumber}?text=${encodeURIComponent(text)}`;
}

/** Random, non-guessable stored proof filename check. */
export function safeProofPath(filename: string): string | null {
  if (!/^[A-Za-z0-9_-]+\.(png|jpg|jpeg|webp|pdf)$/i.test(filename)) return null;
  const full = path.join(config.uploadsDir, filename);
  if (!full.startsWith(config.uploadsDir)) return null;
  return fs.existsSync(full) ? full : null;
}

export function proofDigest(filename: string): string {
  const full = path.join(config.uploadsDir, filename);
  if (!fs.existsSync(full)) return '';
  return crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex').slice(0, 16);
}
