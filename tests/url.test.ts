import { describe, expect, it } from 'vitest';
import { classifyUrl } from '~/src/domain/url';

describe('网址分类：可打开书签', () => {
  it('http 和 https 都是可打开书签，显示域名去掉前导 www.', () => {
    expect(classifyUrl('https://www.xiaohongshu.com/explore')).toEqual({
      openable: true,
      displayHost: 'xiaohongshu.com',
      hostname: 'xiaohongshu.com',
    });
    expect(classifyUrl('http://example.com/')).toEqual({ openable: true, displayHost: 'example.com', hostname: 'example.com' });
  });

  it('去掉 www. 只去开头的一次，其余主机名原样保留', () => {
    expect(classifyUrl('https://www.www.example.com/')).toEqual({
      openable: true,
      displayHost: 'www.example.com',
      hostname: 'www.example.com',
    });
    expect(classifyUrl('https://wwwx.example.com/')).toEqual({
      openable: true,
      displayHost: 'wwwx.example.com',
      hostname: 'wwwx.example.com',
    });
    expect(classifyUrl('https://docs.example.com/')).toEqual({
      openable: true,
      displayHost: 'docs.example.com',
      hostname: 'docs.example.com',
    });
    // 主机名整串就是 www. 时原样保留，副标题不留空
    expect(classifyUrl('https://www./')).toEqual({ openable: true, displayHost: 'www.', hostname: 'www.' });
  });

  it('非默认端口保留，默认端口不出现', () => {
    expect(classifyUrl('http://gitlab.internal:8080/')).toEqual({
      openable: true,
      displayHost: 'gitlab.internal:8080',
      hostname: 'gitlab.internal',
    });
    expect(classifyUrl('http://example.com:80/')).toEqual({ openable: true, displayHost: 'example.com', hostname: 'example.com' });
    expect(classifyUrl('https://example.com:443/')).toEqual({ openable: true, displayHost: 'example.com', hostname: 'example.com' });
    expect(classifyUrl('https://www.example.com:8443/path')).toEqual({
      openable: true,
      displayHost: 'example.com:8443',
      hostname: 'example.com',
    });
  });
});

describe('网址分类：不可打开书签与原因', () => {
  const reasonOf = (url: string): string | undefined => {
    const result = classifyUrl(url);
    return result.openable ? undefined : result.reason;
  };

  it('带账号密码的 http(s) 地址不可打开，副标题只显示域名、不暴露账号密码', () => {
    expect(classifyUrl('https://user:{{PASSWORD_8qv3hgxw}}@example.com/')).toEqual({
      openable: false,
      displayHost: 'example.com',
      reason: '带账号密码的地址',
    });
    expect(classifyUrl('http://user@www.example.com/')).toEqual({
      openable: false,
      displayHost: 'example.com',
      reason: '带账号密码的地址',
    });
    expect(reasonOf('https://:{{PASSWORD_8qv3hgxw}}@example.com/')).toBe('带账号密码的地址');
  });

  it('非 HTTP(S) 的带账号密码地址同样是「带账号密码的地址」，且不暴露账号密码', () => {
    expect(classifyUrl('ssh://user:{{PASSWORD_8qv3hgxw}}@host/')).toEqual({
      openable: false,
      displayHost: 'host',
      reason: '带账号密码的地址',
    });
    expect(classifyUrl('ftp://user:{{PASSWORD_8qv3hgxw}}@files.example.com:2121/logs')).toEqual({
      openable: false,
      displayHost: 'files.example.com:2121',
      reason: '带账号密码的地址',
    });
  });

  it('chrome://、edge://、about: 是内部页面', () => {
    expect(reasonOf('chrome://bookmarks/')).toBe('内部页面暂不支持打开');
    expect(reasonOf('edge://settings/')).toBe('内部页面暂不支持打开');
    expect(reasonOf('about:blank')).toBe('内部页面暂不支持打开');
  });

  it('file:// 是本地文件', () => {
    expect(reasonOf('file:///D:/notes/readme.html')).toBe('本地文件暂不支持打开');
  });

  it('javascript:、data: 及其他非 HTTP(S) 地址出于安全限制不可打开', () => {
    expect(reasonOf('javascript:alert(1)')).toBe('出于安全限制不可打开');
    expect(reasonOf('data:text/html,<h1>hi</h1>')).toBe('出于安全限制不可打开');
    expect(reasonOf('ftp://example.com/file')).toBe('出于安全限制不可打开');
    expect(reasonOf('mailto:someone@example.com')).toBe('出于安全限制不可打开');
  });

  it('无法解析的地址是「地址无效」', () => {
    expect(reasonOf('not a url')).toBe('地址无效');
    expect(reasonOf('')).toBe('地址无效');
    expect(reasonOf('example.com')).toBe('地址无效');
  });

  it('不可打开书签的副标题：有主机名用主机名，没有主机名原样显示地址', () => {
    expect(classifyUrl('chrome://bookmarks/')).toEqual({
      openable: false,
      displayHost: 'chrome://bookmarks/',
      reason: '内部页面暂不支持打开',
    });
    expect(classifyUrl('file:///D:/notes/readme.html')).toEqual({
      openable: false,
      displayHost: 'file:///D:/notes/readme.html',
      reason: '本地文件暂不支持打开',
    });
    expect(classifyUrl('not a url')).toEqual({ openable: false, displayHost: 'not a url', reason: '地址无效' });
  });
});
