import { describe, expect, it } from 'vitest';
import { masker } from '../../shared/rude';

describe('word filter', () => {
  it('hides common swear words at once, as whole words only', () => {
    const mask = masker([]);
    expect(mask('Ý này như SHIT vậy')).toBe('Ý này như S••• vậy');
    expect(mask('đéo hiểu')).toBe('đ••• hiểu');
    expect(mask('Cái đĩa này ở class, dùng Dickens nhé')).toBe('Cái đĩa này ở class, dùng Dickens nhé');
    expect(mask('Mình đi mua cà phê ở lồng đèn')).toBe('Mình đi mua cà phê ở lồng đèn');
  });
  it('hides what the AI found, in any script', () => {
    expect(masker(['ақымақ'])('Сен ақымақсың ба, ақымақ')).toBe('Сен ақымақсың ба, а•••');
    expect(masker(['笨蛋'])('你是笨蛋吗')).toBe('你是笨•••吗');
    expect(masker(['a+b (c'])('x a+b (c y')).toBe('x a••• y');
  });
  it('matches text typed with combining marks', () => {
    expect(masker([])('đéo'.normalize('NFD'))).toBe('đ•••');
  });
});
