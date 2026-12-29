import { describe, expect, it } from 'vitest';
import { displayHost } from '~/src/domain/url';

describe('书签的显示域名', () => {
  it('去掉前导 www.', () => {
    expect(displayHost('https://www.xiaohongshu.com/explore')).toBe('xiaohongshu.com');
  });

  it('非默认端口保留，默认端口不出现', () => {
    expect(displayHost('http://gitlab.internal:8080/')).toBe('gitlab.internal:8080');
    expect(displayHost('https://example.com:443/')).toBe('example.com');
  });

  it('解析不出主机名（内部页面、本地文件、坏地址）时原样显示地址', () => {
    expect(displayHost('chrome://bookmarks/')).toBe('chrome://bookmarks/');
    expect(displayHost('file:///D:/notes/readme.html')).toBe('file:///D:/notes/readme.html');
    expect(displayHost('not a url')).toBe('not a url');
  });
});
