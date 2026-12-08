import { createContext, useState, useContext, useEffect, ReactNode } from 'react';
import { useRouter } from 'next/router';
import apiClient from '@/lib/apiClient';

export interface AuthUser {
    id: string;
    email: string;
    firstName?: string;
    lastName?: string;
    role: 'passenger' | 'driver' | 'admin' | 'vehicle_owner';
    permissions?: string[];
    referralCode?: string;
    [key: string]: any;
}

interface AuthContextType {
    isAuthenticated: boolean;
    user: AuthUser | null;
    login: (token: string, userData: AuthUser, rememberMe?: boolean) => void;
    logout: () => void;
    updateUser: (userData: AuthUser) => void;
    loading: boolean;
    hasPermission: (permission: string) => boolean;
    refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
    const [user, setUser] = useState<AuthUser | null>(null);
    const [loading, setLoading] = useState(true);
    const router = useRouter();

    const getActiveStorage = () => {
        if (typeof window === 'undefined') return null;
        if (sessionStorage.getItem('authToken') && !localStorage.getItem('authToken')) {
            return sessionStorage;
        }
        return localStorage;
    };

    const refreshProfile = async () => {
        const storage = getActiveStorage();
        const token = storage?.getItem('authToken');
        const userDataString = storage?.getItem('authUser');
        if (!token || !userDataString) return;

        try {
            const currentUser = JSON.parse(userDataString);
            const response = await apiClient.get(`/settings/user/${currentUser.id}`);

            const freshUser = { ...currentUser, ...response.data };
            storage?.setItem('authUser', JSON.stringify(freshUser));
            setUser(freshUser);
        } catch (error) {
            console.error("Failed to refresh profile", error);
        }
    };

    useEffect(() => {
        // On initial load, check localStorage or sessionStorage for existing session
        const storage = getActiveStorage();
        const token = storage?.getItem('authToken');
        const userDataString = storage?.getItem('authUser');

        if (token && userDataString) {
            try {
                const parsedUser = JSON.parse(userDataString);
                setUser(parsedUser);

                // Trigger background refresh if token exists
                apiClient.get(`/settings/user/${parsedUser.id}`).then(res => {
                    const freshUser = { ...parsedUser, ...res.data };
                    storage?.setItem('authUser', JSON.stringify(freshUser));
                    setUser(freshUser);
                }).catch(e => console.error("Background profile sync failed", e));

            } catch (e) {
                console.error("Failed to parse auth user", e);
                localStorage.removeItem('authToken');
                localStorage.removeItem('authUser');
                sessionStorage.removeItem('authToken');
                sessionStorage.removeItem('authUser');
            }
        }
        setLoading(false);
    }, []);

    const login = (token: string, userData: AuthUser, rememberMe = true) => {
        const normalizedUser: AuthUser = {
            ...userData,
            driverProfileId: userData.driverProfileId || userData.driverProfile?.id,
        };
        if (rememberMe) {
            sessionStorage.removeItem('authToken');
            sessionStorage.removeItem('authUser');
            localStorage.setItem('authToken', token);
            localStorage.setItem('authUser', JSON.stringify(normalizedUser));
        } else {
            localStorage.removeItem('authToken');
            localStorage.removeItem('authUser');
            sessionStorage.setItem('authToken', token);
            sessionStorage.setItem('authUser', JSON.stringify(normalizedUser));
        }
        setUser(normalizedUser);

        // Fetch fresh settings immediately
        // Just triggering without await to not block redirect
        refreshProfile();

        // Honor safe relative redirect URL if provided (e.g. /login?redirect=/vehicles/register)
        const rawRedirect = typeof router.query.redirect === 'string' ? router.query.redirect : '';
        if (rawRedirect.startsWith('/') && !rawRedirect.startsWith('//')) {
            router.push(rawRedirect);
            return;
        }

        // Redirect based on role (case-insensitive for backend enums)
        const lowerRole = String(normalizedUser.role || '').toLowerCase();
        if (lowerRole === 'driver') {
            router.push('/drivers/dashboard');
        } else if (lowerRole === 'vehicle_owner' || normalizedUser.fleetManagerId) {
            router.push('/fleet/dashboard');
        } else {
            router.push('/dashboard');
        }
    };

    const logout = () => {
        localStorage.removeItem('authToken');
        localStorage.removeItem('authUser');
        sessionStorage.removeItem('authToken');
        sessionStorage.removeItem('authUser');
        // Clean up legacy & corporate keys if they exist
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        localStorage.removeItem('cabi_corp_token');

        setUser(null);
        router.push('/');
    };

    const updateUser = (userData: AuthUser) => {
        localStorage.setItem('authUser', JSON.stringify(userData));
        setUser(userData);
    };

    const hasPermission = (permission: string) => {
        if (!user || !user.permissions) return false;
        return user.permissions.includes('*') || user.permissions.includes(permission);
    };

    return (
        <AuthContext.Provider value={{ isAuthenticated: !!user, user, login, logout, updateUser, loading, hasPermission, refreshProfile }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};
