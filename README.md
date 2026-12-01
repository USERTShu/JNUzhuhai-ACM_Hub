# JNU珠海ACM基地

暨南大学珠海校区 ACM 团队的训练与资源站点。

## 本地运行

需要 Linux、Node.js 22.13 或更新版本、Bash、`flock` 和 `curl`。应用使用 Node.js 内置的 SQLite 和密码散列功能，无需安装 npm 依赖。

```bash
./start.sh
./stop.sh
```

启动后访问 <http://localhost:3000>。重复执行启动或关闭脚本不会创建重复进程。若要使用其他端口，可执行 `ACM_PORT=3001 ./start.sh`。


