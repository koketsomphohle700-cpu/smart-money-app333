import { RateLimiter } from './security.js';

/** Shared limiters, sized from configuration. */
export const loginAttemptLimiter = new RateLimiter(12, 15 * 60 * 1000);
export const scanUserLimiter = new RateLimiter(30, 60 * 60 * 1000);
export const scanIpLimiter = new RateLimiter(90, 60 * 60 * 1000);
export const uploadLimiter = new RateLimiter(20, 60 * 60 * 1000);
/** Administrator portal sign-in is deliberately tighter than customer login. */
export const adminPortalLimiter = new RateLimiter(6, 15 * 60 * 1000);
/** Licence key redemption: enough for a genuine retry, tight enough to stop guessing. */
export const licenceActivationLimiter = new RateLimiter(10, 15 * 60 * 1000);
