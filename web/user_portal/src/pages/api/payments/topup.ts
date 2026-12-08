import type { NextApiRequest, NextApiResponse } from 'next';
import { initiateAirtelCollection } from '@/lib/airtelMoney';
import { initiateStkPush } from '@/lib/mpesa';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    const caller = requireAuth(req, res);
    if (!caller) return;

    const { userId, phone, amount, provider = 'MPESA' } = req.body ?? {};
    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount < 10 || numericAmount > 250000) {
        return res.status(400).json({ success: false, message: 'Top-up amount must be between KES 10 and KES 250,000.' });
    }

    const callerId = String(caller.sub || caller.id).trim();
    if (userId && String(userId).trim() !== callerId && caller.role !== 'ADMIN') {
        return res.status(403).json({ success: false, message: 'Forbidden: Cannot initiate top-up for another account.' });
    }

    const upperProvider = String(provider).toUpperCase();
    if (!['MPESA', 'AIRTEL', 'AIRTEL_MONEY'].includes(upperProvider)) {
        return res.status(400).json({ success: false, message: 'Unsupported payment provider. Use MPESA or AIRTEL_MONEY.' });
    }

    if (!phone) {
        return res.status(400).json({ success: false, message: 'Phone number is required for mobile money top-up.' });
    }

    const reference = `TOPUP-${Date.now()}`;

    try {
        let providerResult: any;

        if (upperProvider === 'AIRTEL_MONEY' || upperProvider === 'AIRTEL') {
            providerResult = await initiateAirtelCollection({
                phone: String(phone),
                amount: numericAmount,
                reference,
            });
        } else {
            const mpesaRes = await initiateStkPush({
                phone: String(phone),
                amount: numericAmount,
                accountReference: reference,
                transactionDesc: 'CABI Wallet Top-Up',
            });
            if (!mpesaRes.success && !process.env.MPESA_CONSUMER_KEY && process.env.NODE_ENV !== 'production') {
                providerResult = {
                    success: true,
                    mode: 'sandbox_mock',
                    transactionId: `MPESA-SIM-${Date.now()}`,
                    message: `M-Pesa STK Push simulated for ${phone} (KES ${numericAmount}).`,
                };
            } else {
                providerResult = {
                    success: mpesaRes.success,
                    transactionId: mpesaRes.checkoutRequestId || reference,
                    message: mpesaRes.customerMessage || mpesaRes.error || 'M-Pesa STK Push sent.',
                };
            }
        }

        if (!providerResult?.success) {
            return res.status(400).json({ success: false, message: providerResult?.message || 'Top-up failed.' });
        }

        // Never credit wallet synchronously before verified provider callback settlement
        return res.status(200).json({
            success: true,
            status: 'PENDING_CONFIRMATION',
            provider: upperProvider,
            amount: numericAmount,
            transactionId: providerResult.transactionId,
            message: providerResult.message,
        });
    } catch (error: any) {
        console.error('Top-up error:', error);
        return res.status(500).json({ success: false, message: 'Top-up failed.' });
    }
}
