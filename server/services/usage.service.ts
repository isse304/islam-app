import { UserUsage, IUserUsage } from '../models/UserUsage';
import { StripeService } from './stripe.service';

export class UsageService {
    private stripeService: StripeService;

    constructor(stripeService: StripeService) {
        this.stripeService = stripeService;
    }

    async getOrCreateUsage(userId: string): Promise<IUserUsage> {
        let usage = await UserUsage.findOne({ userId });
        
        if (!usage) {
            usage = await UserUsage.create({ 
                userId,
                status: 'free',
                aiRequests: {
                    count: 0,
                    lastRequest: new Date()
                },
                aiRequestLimit: 0 // Free users have no AI access
            });
        }
        
        return usage;
    }

    /**
     * Complimentary grants should not inherit the Stripe daily cap. 1_000_000
     * is treated as uncapped for the rest of the claim window.
     */
    async ensureUnlimitedManualAccess(usage: IUserUsage): Promise<IUserUsage> {
        if (usage.aiRequestLimit >= 1_000_000 && usage.status === 'active') {
            return usage;
        }
        usage.aiRequestLimit = 1_000_000;
        usage.status = 'active';
        await usage.save();
        return usage;
    }

    async ensurePremiumDailyLimit(usage: IUserUsage): Promise<IUserUsage> {
        if (usage.aiRequestLimit >= 1_000_000 || usage.aiRequestLimit < 0) {
            return usage;
        }
        const dailyLimit = parseInt(process.env['DAILY_USER_LIMIT'] || '50', 10);
        if (usage.aiRequestLimit && usage.aiRequestLimit > 0) {
            return usage;
        }
        usage.aiRequestLimit = Number.isFinite(dailyLimit) && dailyLimit > 0 ? dailyLimit : 50;
        usage.status = 'active';
        await usage.save();
        return usage;
    }

    async incrementAIUsage(userId: string): Promise<void> {
        const usage = await UserUsage.findOne({ userId });
        if (!usage) {
            throw new Error('User usage record not found');
        }

        try {
            // Check subscription status
            const status = await this.stripeService.getSubscriptionStatus(userId);
            // A trial is premium too; requiring 'active' made every trial user fail here.
            const isActive = status === 'active' || status === 'trialing';
            
            if (!isActive) {
                throw new Error('Premium subscription required');
            }

            await usage.incrementAIRequestCount();
        } catch (error) {
            console.error('Error incrementing AI usage:', error);
            throw error;
        }
    }

    async validateAIRequest(userId: string, tokenCount: number): Promise<boolean> {
        const usage = await UserUsage.findOne({ userId });
        if (!usage) {
            throw new Error('User usage record not found');
        }

        const canMakeRequest = await usage.canMakeAIRequest();
        const isValidTokenCount = usage.validateTokenCount(tokenCount);

        return canMakeRequest && isValidTokenCount;
    }

    async getUserUsageStats(userId: string): Promise<{
        subscription: {
            status: string;
        };
        usage: {
            aiRequests: number;
        };
    }> {
        const [usage, status] = await Promise.all([
            UserUsage.findOne({ userId }),
            this.stripeService.getSubscriptionStatus(userId)
        ]);

        if (!usage) {
            throw new Error('User usage record not found');
        }

        return {
            subscription: {
                status
            },
            usage: {
                aiRequests: usage.aiRequests.count
            }
        };
    }

    async getUserLimits(userId: string) {
        const usage = await this.getOrCreateUsage(userId);
        // Always return the limit from environment variable
        const currentLimit = parseInt(process.env['DAILY_USER_LIMIT'] || '50');
        return {
            aiRequests: {
                limit: currentLimit, // Use limit from env variable
                used: usage.aiRequests.count
            }
        };
    }
} 