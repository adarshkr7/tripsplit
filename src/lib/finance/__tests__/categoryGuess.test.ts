import { describe, expect, it } from 'vitest';
import { categoryLabel, guessCategory } from '../categoryGuess';

describe('guessCategory', () => {
  it('maps food terms', () => {
    expect(guessCategory('Jaipur thali dinner')).toBe('food');
    expect(guessCategory('Morning chai and snacks')).toBe('food');
    expect(guessCategory('Cafe coffee day')).toBe('food');
    expect(guessCategory('Chole bhature')).toBe('food');
  });

  it('maps transport terms', () => {
    expect(guessCategory('Uber cab fare')).toBe('transport');
    expect(guessCategory('Auto rickshaw ride')).toBe('transport');
    expect(guessCategory('Train ticket to Jaipur')).toBe('transport');
    expect(guessCategory('Flight to Mumbai')).toBe('transport');
    expect(guessCategory('Petrol pump')).toBe('transport');
    expect(guessCategory('Scooter rental')).toBe('transport');
  });

  it('maps stay terms', () => {
    expect(guessCategory('Zostel hostel stay')).toBe('stay');
    expect(guessCategory('Airbnb booking')).toBe('stay');
    expect(guessCategory('Hotel room')).toBe('stay');
    expect(guessCategory('Guest house')).toBe('stay');
  });

  it('maps activities terms', () => {
    expect(guessCategory('Amber Fort entry ticket')).toBe('activities');
    expect(guessCategory('Boat ride on Lake Pichola')).toBe('activities');
    expect(guessCategory('Camel safari')).toBe('activities');
    expect(guessCategory('Museum visit')).toBe('activities');
  });

  it('maps shopping terms', () => {
    expect(guessCategory('Souvenir from bazaar')).toBe('shopping');
    expect(guessCategory('Market shopping')).toBe('shopping');
  });

  it('is case-insensitive and punctuation tolerant', () => {
    expect(guessCategory('THALI Dinner!')).toBe('food');
    expect(guessCategory('cab/uber')).toBe('transport');
    expect(guessCategory('hotel_check-in')).toBe('stay');
  });

  it('returns null for unrecognized titles', () => {
    expect(guessCategory('Random thing')).toBeNull();
    expect(guessCategory('')).toBeNull();
    expect(guessCategory('   ')).toBeNull();
  });

  it('stops at the first matching category (ordered rules)', () => {
    // 'taxi' isn't a rule; 'market' is shopping, 'cafe' is food.
    expect(guessCategory('Cafe market')).toBe('food'); // cafe matched first
  });
});

describe('categoryLabel', () => {
  it('returns human labels', () => {
    expect(categoryLabel('food')).toBe('Food');
    expect(categoryLabel('stay')).toBe('Stay');
    expect(categoryLabel('other')).toBe('Other');
  });
});
