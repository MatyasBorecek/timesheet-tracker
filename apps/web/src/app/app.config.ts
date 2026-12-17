import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { errorInterceptor } from './core/api/error.interceptor';
import { provideApiConfiguration } from './core/api/generated';
import { AuthService } from './core/auth/auth.service';
import { authInterceptor } from './core/auth/auth.interceptor';
import { SessionSync } from './core/session-sync';

export const API_BASE_URL = '/api/v1';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withFetch(), withInterceptors([errorInterceptor, authInterceptor])),
    provideApiConfiguration(API_BASE_URL),
    // Resolve the session (silent refresh via the httpOnly cookie) before the first navigation.
    provideAppInitializer(() => {
      inject(SessionSync);
      return inject(AuthService).bootstrap();
    }),
  ],
};
