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
    <div className='flex h-screen items-center justify-center bg-background px-4'>
      <div className='mx-auto max-w-md'>
        <div className='rounded-lg border bg-card text-card-foreground shadow-sm p-6'>
          <div className='space-y-1 mb-6'>
            <h2 className='text-2xl font-bold text-foreground'>Welcome back</h2>
            <p className='text-sm text-muted-foreground'>
              Enter your credentials below
            </p>
          </div>
          <div className='space-y-4'>
            <form onSubmit={handleSubmit} className='space-y-4'>
              <div className='space-y-2'>
                <Label htmlFor='email'>Email</Label>
                <Input
                  id='email'
                  type='email'
                  name='email'
                  required
                  placeholder='you@example.com'
                />
              </div>
              <div className='space-y-2'>
                <Label htmlFor='password'>Password</Label>
                <Input id='password' type='password' name='password' required />
              </div>
              <Button type='submit' disabled={isPending} className='w-full'>
                Sign in
              </Button>
            </form>
          </div>
          <div className='mt-4 text-center'>
            Don't have an account?{" "}
            <Link
              to='/register'
              className='text-primary underline-offset-4 hover:underline'>
              Register
            </Link>
          </div>
        </div>
      </div>
    </div>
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
    <div className='flex h-screen items-center justify-center bg-background px-4'>
      <div className='mx-auto max-w-md'>
        <div className='rounded-lg border bg-card text-card-foreground shadow-sm p-6'>
          <div className='space-y-1 mb-6'>
            <h2 className='text-2xl font-bold text-foreground'>
              Create an account
            </h2>
            <p className='text-sm text-muted-foreground'>
              Fill in your details below
            </p>
          </div>
          <div className='space-y-4'>
            <form onSubmit={handleSubmit} className='space-y-4'>
              <div className='space-y-2'>
                <Label htmlFor='name'>Full name</Label>
                <Input id='name' name='name' placeholder='John Doe' />
              </div>
              <div className='space-y-2'>
                <Label htmlFor='email'>Email</Label>
                <Input
                  id='email'
                  type='email'
                  name='email'
                  required
                  placeholder='you@example.com'
                />
              </div>
              <div className='space-y-2'>
                <Label htmlFor='password'>Password</Label>
                <Input id='password' type='password' name='password' required />
              </div>
              <Button type='submit' disabled={isPending} className='w-full'>
                Create account
              </Button>
            </form>
          </div>
          <div className='mt-4 text-center'>
            Already have an account?{" "}
            <Link
              to='/login'
              className='text-primary underline-offset-4 hover:underline'>
              Sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
