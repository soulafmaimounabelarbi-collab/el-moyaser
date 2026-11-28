import { cookies } from 'next/headers';
import { SHOP_COOKIE } from '@/lib/tenant';
import { LoginForm } from './login-form';

export const dynamic = 'force-dynamic';

export default function LoginPage({ searchParams }: { searchParams: { next?: string } }) {
  const shop = cookies().get(SHOP_COOKIE)?.value ?? '';
  return <LoginForm initialShop={shop} next={searchParams.next} />;
}
