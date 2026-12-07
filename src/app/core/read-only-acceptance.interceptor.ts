import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { map, throwError } from 'rxjs';

interface PublicCard {
  title: string;
  entity_name: string;
  category?: string;
  supporters_count?: number;
  created_at?: string;
  end_date?: string;
}

export const readOnlyAcceptance: HttpInterceptorFn = (request, next) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return throwError(() => new HttpErrorResponse({ status: 403, statusText: 'Read-only acceptance' }));
  }
  if (request.url !== '/api/campaigns/discover') return next(request);

  const params = request.params;
  const search = (params.get('search') ?? '').trim().toLowerCase();
  const category = params.get('category');
  const sort = params.get('sortBy');
  const page = Math.max(0, Number(params.get('page')) || 0);
  const limit = Math.min(100, Math.max(1, Number(params.get('limit')) || 12));
  return next(request).pipe(map(event => {
    if (!(event instanceof HttpResponse)) return event;
    const body = event.body as { campaigns?: PublicCard[] } | null;
    if (!Array.isArray(body?.campaigns)) return event;
    const cards = body.campaigns.filter(card =>
      (!category || card.category === category) &&
      (!search || [card.title, card.entity_name].some(value => value?.toLowerCase().includes(search))));
    cards.sort((left, right) => {
      if (sort === 'popular') return (right.supporters_count ?? 0) - (left.supporters_count ?? 0);
      if (sort === 'ending_soon') return (left.end_date ?? '~').localeCompare(right.end_date ?? '~');
      return (right.created_at ?? '').localeCompare(left.created_at ?? '');
    });
    return event.clone({ body: { campaigns: cards.slice(page * limit, (page + 1) * limit), total: cards.length, page, limit } });
  }));
};
