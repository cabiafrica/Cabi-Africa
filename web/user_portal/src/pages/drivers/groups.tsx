import { useEffect } from 'react';
import { useRouter } from 'next/router';

export default function DriverGroupsRedirectPage() {
    const router = useRouter();

    useEffect(() => {
        router.replace('/drivers/group-register');
    }, [router]);

    return null;
}
