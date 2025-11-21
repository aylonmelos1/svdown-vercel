import { getResolvedLink, hashLink, rememberResolvedLink } from '../resolvedLinkStore';

describe('resolvedLinkStore', () => {
    const baseLink = 'https://example.com/video/123';

    it('stores and retrieves a resolved link with truncated fields', () => {
        const hash = hashLink(baseLink);
        const longText = 'x'.repeat(605);

        rememberResolvedLink(hash, baseLink, {
            service: 'shopee',
            caption: longText,
            description: longText,
            title: longText,
        });

        const stored = getResolvedLink(hash);
        expect(stored).not.toBeNull();
        expect(stored?.link).toBe(baseLink);
        expect(stored?.service).toBe('shopee');
        expect(stored?.caption).toHaveLength(601); // 600 chars + ellipsis
        expect(stored?.description).toHaveLength(601);
        expect(stored?.title).toHaveLength(601);
    });

    it('expires items after TTL', () => {
        jest.useFakeTimers();
        const now = Date.now();
        jest.setSystemTime(now);

        const hash = hashLink(`${baseLink}-ttl`);
        rememberResolvedLink(hash, `${baseLink}-ttl`, { caption: 'short' });
        expect(getResolvedLink(hash)).not.toBeNull();

        jest.setSystemTime(now + 5 * 60 * 1000 + 1);

        expect(getResolvedLink(hash)).toBeNull();
        jest.useRealTimers();
    });

    it('hashes links deterministically', () => {
        const hash1 = hashLink(baseLink);
        const hash2 = hashLink(baseLink);
        expect(hash1).toBe(hash2);
    });
});
