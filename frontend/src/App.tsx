"use client";

import * as React from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  Outlet,
  Link,
  useNavigate,
} from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Boxes } from "lucide-react";
import { api } from "@/services/api";
import { useMe } from "@/services/api-hooks";
import { MainLayout } from "@/components/layout/MainLayout";
import { extractErrorMessage } from "@/services/api";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DashboardPage } from "./pages/DashboardPage";
import { ProductResearchPage } from "./pages/ProductResearchPage";
import { ProductImporterPage } from "./pages/ProductImporterPage";
import { ImportedProductsPage } from "./pages/ImportedProductsPage";
import { CSVExportsPage } from "./pages/CSVExportsPage";
import { CategoriesPage } from "./pages/CategoriesPage";
import { ApiSettingsPage } from "./pages/ApiSettingsPage";
import { ImportHistoryPage } from "./pages/ImportHistoryPage";
import { SystemLogsPage } from "./pages/SystemLogsPage";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path='/login' element={<LoginPage />} />
        <Route path='/register' element={<RegisterPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<MainLayout />}>
            <Route path='/' element={<Navigate to='/dashboard' replace />} />
            <Route path='/dashboard' element={<DashboardPage />} />
            <Route path='/research' element={<ProductResearchPage />} />
            <Route path='/import' element={<ProductImporterPage />} />
            <Route path='/products' element={<ImportedProductsPage />} />
            <Route path='/exports' element={<CSVExportsPage />} />
            <Route path='/categories' element={<CategoriesPage />} />
            <Route path='/settings' element={<ApiSettingsPage />} />
            <Route path='/history' element={<ImportHistoryPage />} />
            <Route path='/logs' element={<SystemLogsPage />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

function RequireAuth() {
  const { data: me, isLoading } = useMe();

  if (isLoading) return null;

  if (!me?.user) {
    return <Navigate to='/login' replace />;
  }

  return <Outlet />;
}

function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { email: string; password: string }) => {
      const { data } = await api.post("/auth/login", input);
      return data as {
        user: { id: string; email: string; name?: string | null; role: string };
        token?: string;
      };
    },
    onSuccess: (data) => {
      // Fallback for browsers that block cross-site cookies
      if (data?.token) localStorage.setItem("ali_ds_token", data.token);
      // Optimistically set the user data so RequireAuth has it immediately
      qc.setQueryData(["me"], { user: data.user });
    },
  });
}

function useRegister() {
  return useMutation({
    mutationFn: async (input: {
      email: string;
      password: string;
      name?: string;
    }) => {
      const { data } = await api.post("/auth/register", input);
      return data;
    },
  });
}

function AuthShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className='relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-10'>
      <div
        aria-hidden='true'
        className='pointer-events-none absolute -left-32 -top-32 h-80 w-80 rounded-full bg-primary/10 blur-3xl'
      />
      <div
        aria-hidden='true'
        className='pointer-events-none absolute -bottom-40 -right-24 h-96 w-96 rounded-full bg-info/10 blur-3xl'
      />
      <div className='relative w-full max-w-md'>
        <div className='mb-6 flex items-center justify-center gap-3'>
          <div className='flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm'>
            <Boxes className='h-6 w-6' aria-hidden='true' />
          </div>
          <div>
            <div className='text-xl font-bold tracking-tight text-foreground'>
              Auto<span className='text-primary-text'>Drop</span>
            </div>
            <div className='text-xs text-muted-foreground'>
              Dropshipping Research Suite
            </div>
          </div>
        </div>

        <div className='rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-soft sm:p-8'>
          <div className='mb-6 space-y-1.5'>
            <h1 className='text-2xl font-semibold tracking-tight text-foreground'>
              {title}
            </h1>
            <p className='text-sm text-muted-foreground'>{description}</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function LoginPage() {
  const { mutate: login, isPending } = useLogin();
  const { toast } = useToast();
  const navigate = useNavigate();
  const { data: me, isLoading } = useMe();

  // Redirect authenticated users away from login page
  if (!isLoading && me?.user) {
    return <Navigate to='/dashboard' replace />;
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;

    login(
      { email, password },
      {
        onSuccess: () => {
          toast({ title: "Logged in", description: "Welcome back." });
          navigate("/dashboard", { replace: true });
        },
        onError: (err) => {
          toast({
            title: "Login failed",
            description: extractErrorMessage(err),
            variant: "destructive",
          });
        },
      },
    );
  }

  return (
    <AuthShell
      title='Welcome back'
      description='Sign in to your AutoDrop workspace to continue researching and importing products.'>
      <form onSubmit={handleSubmit} className='space-y-4'>
        <div className='space-y-2'>
          <Label htmlFor='email'>Email</Label>
          <Input
            id='email'
            type='email'
            name='email'
            required
            autoComplete='email'
            placeholder='you@example.com'
          />
        </div>
        <div className='space-y-2'>
          <Label htmlFor='password'>Password</Label>
          <Input
            id='password'
            type='password'
            name='password'
            required
            autoComplete='current-password'
            placeholder='••••••••'
          />
        </div>
        <Button type='submit' disabled={isPending} className='w-full'>
          {isPending ? "Signing in..." : "Sign in"}
        </Button>
      </form>
      <div className='mt-6 text-center text-sm text-muted-foreground'>
        Don't have an account?{" "}
        <Link
          to='/register'
          className='font-medium text-primary-text underline-offset-4 hover:text-primary-active hover:underline'>
          Register
        </Link>
      </div>
    </AuthShell>
  );
}

function RegisterPage() {
  const { mutate: register, isPending } = useRegister();
  const { toast } = useToast();
  const navigate = useNavigate();
  const { data: me, isLoading } = useMe();

  // Redirect authenticated users away from register page
  if (!isLoading && me?.user) {
    return <Navigate to='/dashboard' replace />;
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;
    const name = formData.get("name") as string;

    register(
      { email, password, name },
      {
        onSuccess: () => {
          toast({ title: "Account created", description: "Welcome!" });
          navigate("/dashboard", { replace: true });
        },
        onError: (err) => {
          toast({
            title: "Registration failed",
            description: extractErrorMessage(err),
            variant: "destructive",
          });
        },
      },
    );
  }

  return (
    <AuthShell
      title='Create an account'
      description='Start researching AliExpress products and building your store catalog.'
    >
      <form onSubmit={handleSubmit} className='space-y-4'>
        <div className='space-y-2'>
          <Label htmlFor='name'>Full name</Label>
          <Input
            id='name'
            name='name'
            autoComplete='name'
            placeholder='John Doe'
          />
        </div>
        <div className='space-y-2'>
          <Label htmlFor='email'>Email</Label>
          <Input
            id='email'
            type='email'
            name='email'
            required
            autoComplete='email'
            placeholder='you@example.com'
          />
        </div>
        <div className='space-y-2'>
          <Label htmlFor='password'>Password</Label>
          <Input
            id='password'
            type='password'
            name='password'
            required
            autoComplete='new-password'
            placeholder='Create a secure password'
          />
        </div>
        <Button type='submit' disabled={isPending} className='w-full'>
          {isPending ? "Creating account..." : "Create account"}
        </Button>
      </form>
      <div className='mt-6 text-center text-sm text-muted-foreground'>
        Already have an account?{" "}
        <Link
          to='/login'
          className='font-medium text-primary-text underline-offset-4 hover:text-primary-active hover:underline'>
          Sign in
        </Link>
      </div>
    </AuthShell>
  );
}
