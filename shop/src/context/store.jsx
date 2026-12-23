import { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import Fuse from 'fuse.js';
import { supabase } from '../lib/supabase.js';
import { validateOrderItems } from '../lib/validation.js';

const StoreContext = createContext(null);
export const useStore = () => useContext(StoreContext);

const LOCAL_STORAGE_KEY_CART = 'urban_thread_cart_v2';
const LOCAL_STORAGE_KEY_WISHLIST = 'urban_thread_wishlist_v2';

function normalizeProduct(row) {
  return {
    ...row,
    originalPrice: row.original_price ?? row.originalPrice ?? null,
    reviewCount: row.review_count ?? row.reviewCount ?? 0,
    isNew: row.is_new ?? row.isNew ?? false,
    inventoryTracking: row.inventory_tracking ?? row.inventoryTracking ?? false,
    soldout: row.soldout || []
  };
}

export function StoreProvider({ children }) {
  // Customer authentication state is held in Supabase Auth; no privileged role is exposed in the storefront.
  // --- Live catalogue state ---
  const [products, setProducts] = useState([]);
  const [catalogueError, setCatalogueError] = useState('');
  const [loading, setLoading] = useState(true);

  // Keep the current catalogue in shared application state.
  const saveCatalog = useCallback((updatedList) => {
    setProducts(updatedList);
  }, []);

  // --- Cart State ---
  const [cart, setCart] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY_CART)) || [];
    } catch {
      return [];
    }
  });
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [discountCode, setDiscountCode] = useState('');
  const [discountPercent, setDiscountPercent] = useState(0);

  // --- Wishlist State ---
  const [wishlist, setWishlist] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY_WISHLIST)) || [];
    } catch {
      return [];
    }
  });

  // --- Orders State ---
  const [orders, setOrders] = useState([]);

  // --- Auth State ---
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [session, setSession] = useState(undefined);

  // --- Toasts State ---
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((message, type = 'success') => {
    const id = Date.now() + Math.random().toString(36).substring(2, 6);
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3500);
  }, []);

  const removeToast = useCallback(id => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  // --- Load the authoritative catalogue from Supabase ---
  const loadProducts = useCallback(async () => {
    if (!supabase) {
      setProducts([]);
      setCatalogueError('The live catalogue is unavailable because the Supabase store connection is not configured.');
      setLoading(false);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .eq('is_active', true)
        .order('created_at', { ascending: false });
      if (error) throw error;
      saveCatalog((data || []).map(normalizeProduct));
      setCatalogueError('');
    } catch (error) {
      console.error('Could not load the product catalogue:', error);
      setProducts([]);
      setCatalogueError('The live catalogue could not be loaded. Check the store database connection and access policies.');
      addToast('The store catalogue could not be loaded. Please refresh and try again.', 'error');
    } finally {
      setLoading(false);
    }
  }, [saveCatalog, addToast]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  // Sync Cart to LocalStorage
  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY_CART, JSON.stringify(cart));
    } catch (e) {
      console.warn('Failed to save cart to localStorage', e);
    }
  }, [cart]);

  // Sync Wishlist to LocalStorage
  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY_WISHLIST, JSON.stringify(wishlist));
    } catch (e) {
      console.warn('Failed to save wishlist', e);
    }
  }, [wishlist]);

  // --- Supabase Auth and trusted role resolution ---
  useEffect(() => {
    if (!supabase) {
      setSession(null);
      setUser(null);
      return undefined;
    }

    const applySession = (activeSession) => {
      setSession(activeSession || null);
      if (!activeSession?.user) {
        setUser(null);
        setProfile(null);
        setOrders([]);
        return;
      }

      const authUser = activeSession.user;
      const baseUser = {
        id: authUser.id,
        email: authUser.email,
        name: authUser.user_metadata?.name || authUser.email?.split('@')[0] || 'Customer',
        role: 'customer',
        roleResolved: false,
        isSupabase: true
      };
      setUser(baseUser);

      const customerUser = { ...baseUser, role: 'customer', roleResolved: true };
      setUser(current => current?.id === authUser.id ? customerUser : current);

      const { data: profileRow, error: profileError } = await supabase
        .from('customer_profiles')
        .select('full_name,phone,state,location')
        .eq('user_id', authUser.id)
        .maybeSingle();
      if (!profileError) setProfile(profileRow || null);

      const { data: orderRows, error: ordersError } = await supabase
        .from('orders')
        .select('*')
        .eq('user_id', authUser.id)
        .order('created_at', { ascending: false });
      if (!ordersError) setOrders(orderRows || []);
      else console.warn('Could not load customer orders:', ordersError);
      });
    };

    supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.warn('Could not restore authentication session:', error);
      applySession(data?.session || null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_, activeSession) => {
      queueMicrotask(() => applySession(activeSession));
    });

    return () => listener?.subscription?.unsubscribe();
  }, []);

  // --- Search Engine (Fuse.js) ---
  const fuse = useMemo(() => {
    return new Fuse(products, {
      keys: ['name', 'category', 'gender', 'description', 'colors'],
      threshold: 0.35,
      ignoreLocation: true
    });
  }, [products]);

  // --- Cart Actions ---
  const addToCart = useCallback((item, openDrawer = true) => {
    const quantity = Math.floor(Number(item.qty) || 1);
    if (!item.id || !item.size || !item.color || quantity < 1 || quantity > 20) {
      addToast('Choose a valid product option and quantity.', 'error');
      return;
    }
    const key = `${item.id}-${item.size}-${item.color}`;
    const existing = cart.find(entry => entry.key === key);
    if ((existing?.qty || 0) + quantity > 20) {
      addToast('Maximum quantity for one product variant is 20.', 'error');
      return;
    }
    setCart(prev => {
      const current = prev.find(entry => entry.key === key);
      if (current) {
        return prev.map(entry => entry.key === key ? { ...entry, qty: entry.qty + quantity } : entry);
      }
      return [...prev, { ...item, qty: quantity, key }];
    });
    addToast(`Added "${item.name}" to bag`, 'success');
    if (openDrawer) setIsCartOpen(true);
  }, [cart, addToast]);

  const setQty = useCallback((key, qty) => {
    const safeQty = Math.min(20, Math.floor(Number(qty) || 0));
    setCart(prev => {
      if (safeQty < 1) return prev.filter(item => item.key !== key);
      return prev.map(item => item.key === key ? { ...item, qty: safeQty } : item);
    });
  }, []);

  const removeFromCart = useCallback((key) => {
    setCart(prev => prev.filter(x => x.key !== key));
    addToast('Item removed from bag', 'info');
  }, [addToast]);

  const clearCart = useCallback(() => {
    setCart([]);
    setDiscountCode('');
    setDiscountPercent(0);
  }, []);

  // --- Promo Code ---
  const applyPromoCode = useCallback((code) => {
    const clean = (code || '').trim().toUpperCase();
    if (clean === 'URBAN15' || clean === 'WELCOME15') {
      setDiscountCode(clean);
      setDiscountPercent(15);
      addToast('Promo code applied: 15% OFF!', 'success');
      return { success: true, message: '15% discount applied!' };
    } else if (clean === 'VIP20') {
      setDiscountCode(clean);
      setDiscountPercent(20);
      addToast('VIP code applied: 20% OFF!', 'success');
      return { success: true, message: '20% VIP discount applied!' };
    } else {
      addToast('Invalid promo code. Try "URBAN15"', 'error');
      return { success: false, message: 'Invalid or expired promo code' };
    }
  }, [addToast]);

  const removePromoCode = useCallback(() => {
    setDiscountCode('');
    setDiscountPercent(0);
    addToast('Promo code removed', 'info');
  }, [addToast]);

  // --- Wishlist Actions ---
  const toggleWishlist = useCallback((productId) => {
    setWishlist(prev => {
      const exists = prev.includes(productId);
      const updated = exists ? prev.filter(id => id !== productId) : [...prev, productId];
      addToast(exists ? 'Removed from wishlist' : 'Saved to wishlist ♥', 'info');
      return updated;
    });
  }, [addToast]);

  const isWishlisted = useCallback((productId) => {
    return wishlist.includes(productId);
  }, [wishlist]);

  // --- Authentication Actions: Supabase is the only account authority ---
  const login = useCallback(async (email, password) => {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!supabase) {
      return { success: false, error: 'Account sign-in is temporarily unavailable because the store authentication service is not configured.' };
    }
    if (!cleanEmail || !password) {
      return { success: false, error: 'Email and password are required.' };
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password
    });
    if (error || !data?.user) {
      const message = error?.message || 'Unable to sign in. Please check your details.';
      addToast(message, 'error');
      return { success: false, error: message };
    }

    const signedInUser = {
      id: data.user.id,
      email: data.user.email,
      name: data.user.user_metadata?.name || data.user.email?.split('@')[0] || 'Customer',
      role: 'customer',
      roleResolved: true,
      isSupabase: true
    };
    setUser(signedInUser);
    addToast(`Welcome back, ${signedInUser.name}!`, 'success');
    return { success: true, user: signedInUser };
  }, [addToast]);

  const signup = useCallback(async (name, email, password) => {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (name || '').trim();
    if (!supabase) {
      return { success: false, error: 'Account registration is unavailable because the store authentication service is not configured.' };
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address.' };
    }
    if (String(password || '').length < 10) {
      return { success: false, error: 'Use a password containing at least 10 characters.' };
    }
    if (!cleanName || cleanName.length > 100) {
      return { success: false, error: 'Please enter your name (maximum 100 characters).' };
    }

    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: { data: { name: cleanName } }
    });
    if (error) {
      addToast(error.message, 'error');
      return { success: false, error: error.message };
    }
    if (data?.session && data?.user) {
      const signedUpUser = {
        id: data.user.id,
        email: data.user.email,
        name: cleanName,
        role: 'customer',
        roleResolved: true,
        isSupabase: true
      };
      setUser(signedUpUser);
    }
    addToast(data?.session ? 'Your account has been created.' : 'Check your email to confirm your account.', 'success');
    return { success: true, user: data?.session ? data.user : null, requiresEmailConfirmation: !data?.session };
  }, [addToast]);

  const logout = useCallback(async () => {
    if (supabase) {
      const { error } = await supabase.auth.signOut();
      if (error) {
        addToast('Could not sign out. Please try again.', 'error');
        return { success: false, error: error.message };
      }
    }
    setUser(null);
    setSession(null);
    setOrders([]);
    setProfile(null);
    addToast('Signed out successfully.', 'info');
    return { success: true };
  }, [addToast]);

  const saveCustomerProfile = useCallback(async (profileData) => {
    if (!supabase || !user?.id) {
      throw new Error('Sign in before saving your delivery profile.');
    }
    const payload = {
      user_id: user.id,
      full_name: String(profileData.full_name || '').trim(),
      phone: String(profileData.phone || '').trim(),
      state: String(profileData.state || '').trim(),
      location: String(profileData.location || '').trim(),
      updated_at: new Date().toISOString()
    };
    if (payload.full_name.length < 2 || payload.full_name.length > 100) {
      throw new Error('Enter a valid name between 2 and 100 characters.');
    }
    if (payload.phone && !/^\+?[0-9\s()-]{7,24}$/.test(payload.phone)) {
      throw new Error('Enter a valid phone number.');
    }
    if (payload.state.length > 100 || payload.location.length > 500) {
      throw new Error('Your delivery details are too long.');
    }
    const { data, error } = await supabase
      .from('customer_profiles')
      .upsert(payload, { onConflict: 'user_id' })
      .select('full_name,phone,state,location')
      .single();
    if (error) throw new Error(error.message || 'Your profile could not be saved.');
    setProfile(data);
    addToast('Delivery profile saved securely.', 'success');
    return data;
  }, [user, addToast]);

  // --- Order Placement: all prices and totals are recalculated by PostgreSQL ---
  const saveOrder = useCallback(async (orderData) => {
    if (!supabase) {
      throw new Error('Checkout is unavailable until the store database is configured.');
    }
    const itemsError = validateOrderItems(orderData.items);
    if (itemsError) throw new Error(itemsError);
    const { data, error } = await supabase.rpc('place_store_order', {
      p_customer_name: orderData.customer_name,
      p_customer_email: orderData.customer_email || user?.email || null,
      p_phone: orderData.phone,
      p_state: orderData.state,
      p_location: orderData.location,
      p_notes: orderData.notes || null,
      p_items: (orderData.items || []).map(item => ({
        id: item.id,
        size: item.size,
        color: item.color,
        qty: item.qty
      })),
      p_discount_code: orderData.discount_code || null
    });
    if (error) {
      console.error('Order creation failed:', error);
      throw new Error(error.message || 'The order could not be recorded.');
    }
    const createdOrder = data;
    setOrders(prev => [createdOrder, ...prev.filter(order => order.id !== createdOrder.id)]);
    return createdOrder;
  }, [user]);

  // --- Computed Cart Totals ---
  const subtotal = useMemo(() => cart.reduce((sum, item) => sum + item.price * item.qty, 0), [cart]);
  const discountAmount = useMemo(() => (subtotal * discountPercent) / 100, [subtotal, discountPercent]);
  const shippingThreshold = 75;
  const shippingFee = subtotal >= shippingThreshold || subtotal === 0 ? 0 : 8.50;
  const total = Math.max(0, subtotal - discountAmount + shippingFee);
  const count = useMemo(() => cart.reduce((sum, item) => sum + item.qty, 0), [cart]);
  const wishlistCount = wishlist.length;

  return (
    <StoreContext.Provider
      value={{
        // Products
        products,
        loading,
        catalogueError,
        loadProducts,
        fuse,

        // Cart
        cart,
        count,
        subtotal,
        discountCode,
        discountPercent,
        discountAmount,
        shippingFee,
        shippingThreshold,
        total,
        isCartOpen,
        setIsCartOpen,
        addToCart,
        add: addToCart,
        setQty,
        removeFromCart,
        clearCart,
        clear: clearCart,
        applyPromoCode,
        removePromoCode,

        // Wishlist
        wishlist,
        wishlistCount,
        toggleWishlist,
        isWishlisted,

        // Orders
        orders,
        saveOrder,
        updateOrderStatus,

        // Customer account
        user,
        profile,
        saveCustomerProfile,
        session,
        login,
        signup,
        logout,

        // Toasts
        toasts,
        addToast,
        removeToast
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}
