import express, { Request, Response, NextFunction } from 'express';
import { StripeService } from '../services/stripe.service';
import { AuthenticatedRequest } from '../types/express';
import { withAuth } from '../middleware/auth';
import { EmailService } from '../services/email.service';

const router = express.Router();
const emailService = new EmailService();
const stripeService = new StripeService(emailService);

// Create checkout session
router.post('/create-checkout', withAuth(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.auth!.uid;
    
    console.log('Creating checkout session for user:', userId);
    
    const session = await stripeService.createCheckoutSession(userId);
    console.log('Checkout session created:', session.id);

    res.json({ url: session.url });
  } catch (error) {
    console.error('Error creating checkout session:', error);
    next(error);
  }
}));

// Create customer portal session
router.post('/create-customer-portal-session', withAuth(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  console.log('Request received for /create-customer-portal-session');
  try {
    const userId = req.auth!.uid;

    // Determine the return URL (back to the profile page)
    const returnUrl = `${process.env['CLIENT_URL']}/profile`; // Adjust if your profile URL is different
    console.log(`Attempting to create portal session for user ${userId}, returning to ${returnUrl}`);

    const portalSession = await stripeService.createCustomerPortalSession(userId, returnUrl);
    console.log(`Portal session created successfully for user ${userId}`);

    res.json({ url: portalSession.url });
  } catch (error) {
    console.error('Error creating customer portal session:', error);
    // Provide a more specific error message if possible
    const errorMessage = error instanceof Error ? error.message : 'Failed to create customer portal session';
    if (errorMessage.includes('Stripe Customer ID not found')) {
        res.status(404).json({ error: 'Customer subscription data not found.' });
    } else {
        res.status(500).json({ error: errorMessage });
    }
    next(error);
  }
}));

// Get subscription status
router.get('/status', withAuth(async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  console.log('Subscription status request received');
  try {
    const userId = req.auth!.uid;
    console.log('[GET /status] Getting subscription status for user:', userId);

    // Premium here has to mean the same thing the feature gates mean. The service
    // applies the period end, refreshes a stale row from Stripe, and checks the claims.
    const { status: effectiveStatus, isPremium: isEffectivelyPremium } =
      await stripeService.getEffectiveSubscription(userId);

    console.log(`[GET /status] Effective status for ${userId}: ${effectiveStatus} (premium: ${isEffectivelyPremium})`);

    res.json({
      success: true,
      status: effectiveStatus,
      plan: isEffectivelyPremium ? 'premium' : 'free',
      features: {
        emotionalDuaSearch: isEffectivelyPremium,
        aiTafsirChat: isEffectivelyPremium,
        duaInsights: isEffectivelyPremium
        // Add other features if they depend on premium status
      }
    });

  } catch (error) {
    console.error('[GET /status] Error getting subscription status:', error);
    next(error);
  }
}));

export default router; 