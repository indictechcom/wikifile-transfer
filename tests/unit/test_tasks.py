"""
Unit tests for background tasks.
"""
import pytest
from unittest.mock import MagicMock, ANY
from tasks import upload_task_item, upload_image_task

class TestTasks:

    def test_upload_task_item_success(self, mocker):
        """
        GIVEN a task item with mock details
        WHEN upload_task_item is called via Celery
        THEN check that it successfully mocks the requests and returns the correct image/page URLs
        """
        mock_get = mocker.patch('tasks.requests.get')
        mock_post = mocker.patch('tasks.requests.post')
        mock_unquote = mocker.patch('tasks.urllib.parse.unquote', side_effect=lambda x: x)
        mock_open = mocker.patch('builtins.open', new_callable=MagicMock)
        mock_os_remove = mocker.patch('tasks.os.remove')
        mock_get_wikitext = mocker.patch('tasks.get_wikitext', return_value="Sample wikitext")

        mock_get.return_value.status_code = 200
        mock_get.return_value.json.return_value = {"query": {"tokens": {"csrftoken": "mock_csrf_token"}}}

        mock_post.return_value.json.return_value = {
            "upload": {
                "imageinfo": {
                    "descriptionurl": "http://mock.wiki/File:mock.jpg",
                    "url": "http://mock.wiki/images/mock.jpg"
                }
            }
        }

        task_item = {
            "lang": "en",
            "trfilename": "mock",
            "addTemplate": False,
            "pageContent": "",
            "editArticle": False,
            "articleLink": ""
        }
        OAuthObj = {
            "consumer_key": "123",
            "consumer_secret": "abc",
            "key": "xyz",
            "secret": "789"
        }

        mocker.patch('tasks.upload_task_item.update_state')
        result = upload_task_item("dummy/path.jpg", "wikipedia", task_item, "jpg", OAuthObj)

        assert "wikipage_url" in result
        assert result["wikipage_url"] == "http://mock.wiki/File:mock.jpg"
        assert result["file_link"] == "http://mock.wiki/images/mock.jpg"

    def test_upload_image_task_success(self, mocker):
        """
        GIVEN an image file to upload
        WHEN upload_image_task is called via Celery
        THEN check that it successfully mocks the Wikimedia API calls and returns the correct image URLs
        """
        mock_get = mocker.patch('tasks.requests.get')
        mock_post = mocker.patch('tasks.requests.post')
        mock_unquote = mocker.patch('tasks.urllib.parse.unquote', side_effect=lambda x: x)
        mock_open = mocker.patch('builtins.open', new_callable=MagicMock)
        mock_os_remove = mocker.patch('tasks.os.remove')
        mock_get_wikitext = mocker.patch('tasks.get_wikitext', return_value="Sample wikitext")

        mock_get.return_value.status_code = 200
        mock_get.return_value.json.return_value = {"query": {"tokens": {"csrftoken": "mock_csrf_token"}}}

        mock_post.return_value.json.return_value = {
            "upload": {
                "imageinfo": {
                    "descriptionurl": "http://mock.wiki/File:mock.jpg",
                    "url": "http://mock.wiki/images/mock.jpg"
                }
            }
        }

        OAuthObj = {
            "consumer_key": "123",
            "consumer_secret": "abc",
            "key": "xyz",
            "secret": "789"
        }

        mocker.patch('tasks.upload_image_task.update_state')
        result = upload_image_task("dummy/path.jpg", "mock", "jpg", "http://mock.endpoint", OAuthObj)

        assert "wikipage_url" in result
        assert result["wikipage_url"] == "http://mock.wiki/File:mock.jpg"
        assert result["file_link"] == "http://mock.wiki/images/mock.jpg"


class TestTaskTempCleanup:
    def _oauth_obj(self):
        return {
            "consumer_key": "123",
            "consumer_secret": "abc",
            "key": "xyz",
            "secret": "789",
        }

    def test_upload_image_task_removes_temp_file_on_success(self, tmp_path, monkeypatch, mocker):
        monkeypatch.chdir(tmp_path)
        temp_dir = tmp_path / "temp_images"
        temp_dir.mkdir()
        temp_file = temp_dir / "async_ok.jpg"
        temp_file.write_bytes(b"image-bytes")

        mock_get = mocker.patch('tasks.requests.get')
        mock_post = mocker.patch('tasks.requests.post')
        mock_get.return_value.json.return_value = {"query": {"tokens": {"csrftoken": "tok"}}}
        mock_post.return_value.json.return_value = {
            "upload": {"imageinfo": {"descriptionurl": "http://w/File:ok.jpg", "url": "http://w/ok.jpg"}}
        }
        mocker.patch('tasks.upload_image_task.update_state')

        upload_image_task("temp_images/async_ok.jpg", "ok", "jpg", "http://mock.endpoint", self._oauth_obj())
        assert not temp_file.exists()

    def test_upload_image_task_removes_temp_file_on_missing_imageinfo(self, tmp_path, monkeypatch, mocker):
        monkeypatch.chdir(tmp_path)
        temp_dir = tmp_path / "temp_images"
        temp_dir.mkdir()
        temp_file = temp_dir / "async_bad_resp.jpg"
        temp_file.write_bytes(b"image-bytes")

        mock_get = mocker.patch('tasks.requests.get')
        mock_post = mocker.patch('tasks.requests.post')
        mock_get.return_value.json.return_value = {"query": {"tokens": {"csrftoken": "tok"}}}
        mock_post.return_value.json.return_value = {"upload": {}}
        mocker.patch('tasks.upload_image_task.update_state')

        result = upload_image_task("temp_images/async_bad_resp.jpg", "bad", "jpg", "http://mock.endpoint", self._oauth_obj())
        assert result["success"] is False
        assert not temp_file.exists()

    def test_upload_image_task_preserves_file_during_retry_and_cleans_after_exhaustion(self, tmp_path, monkeypatch, mocker):
        import requests as req_lib

        monkeypatch.chdir(tmp_path)
        temp_dir = tmp_path / "temp_images"
        temp_dir.mkdir()
        temp_file = temp_dir / "async_retry.jpg"
        temp_file.write_bytes(b"image-bytes")

        mock_get = mocker.patch('tasks.requests.get')
        mock_get.return_value.json.return_value = {"query": {"tokens": {"csrftoken": "tok"}}}
        mocker.patch('tasks.requests.post', side_effect=req_lib.exceptions.Timeout("network timeout"))
        mocker.patch('tasks.upload_image_task.update_state')

        # Attempt 0 (< max_retries=3): file must remain for retry
        upload_image_task.push_request(retries=0)
        try:
            with pytest.raises(req_lib.exceptions.Timeout):
                upload_image_task("temp_images/async_retry.jpg", "retry", "jpg", "http://mock.endpoint", self._oauth_obj())
            assert temp_file.exists()
        finally:
            upload_image_task.pop_request()

        # Final attempt (retries == max_retries): file must be deleted
        upload_image_task.push_request(retries=upload_image_task.max_retries)
        try:
            with pytest.raises(req_lib.exceptions.Timeout):
                upload_image_task("temp_images/async_retry.jpg", "retry", "jpg", "http://mock.endpoint", self._oauth_obj())
            assert not temp_file.exists()
        finally:
            upload_image_task.pop_request()

    def test_upload_task_item_removes_temp_file_on_success_and_failure(self, tmp_path, monkeypatch, mocker):
        monkeypatch.chdir(tmp_path)
        temp_dir = tmp_path / "temp_images"
        temp_dir.mkdir()

        ok_file = temp_dir / "item_ok.jpg"
        ok_file.write_bytes(b"image-bytes")

        mock_get = mocker.patch('tasks.requests.get')
        mock_post = mocker.patch('tasks.requests.post')
        mock_get.return_value.json.return_value = {"query": {"tokens": {"csrftoken": "tok"}}}
        mock_post.return_value.json.return_value = {
            "upload": {"imageinfo": {"descriptionurl": "http://w/File:ok.jpg", "url": "http://w/ok.jpg"}}
        }
        mocker.patch('tasks.upload_task_item.update_state')

        task_item = {"lang": "en", "trfilename": "ok"}
        upload_task_item("temp_images/item_ok.jpg", "wikipedia", task_item, "jpg", self._oauth_obj())
        assert not ok_file.exists()

        # Non-retryable failure (e.g. missing lang) must also remove temp file
        fail_file = temp_dir / "item_fail.jpg"
        fail_file.write_bytes(b"image-bytes")
        with pytest.raises(ValueError):
            upload_task_item("temp_images/item_fail.jpg", "wikipedia", {"lang": "", "trfilename": ""}, "jpg", self._oauth_obj())
        assert not fail_file.exists()

    def test_upload_task_item_preserves_file_during_retry_and_cleans_after_exhaustion(self, tmp_path, monkeypatch, mocker):
        import requests as req_lib

        monkeypatch.chdir(tmp_path)
        temp_dir = tmp_path / "temp_images"
        temp_dir.mkdir()
        temp_file = temp_dir / "item_retry.jpg"
        temp_file.write_bytes(b"image-bytes")

        mock_get = mocker.patch('tasks.requests.get')
        mock_get.return_value.json.return_value = {"query": {"tokens": {"csrftoken": "tok"}}}
        mocker.patch('tasks.requests.post', side_effect=req_lib.exceptions.Timeout("network timeout"))
        mocker.patch('tasks.upload_task_item.update_state')

        task_item = {"lang": "en", "trfilename": "retry"}

        upload_task_item.push_request(retries=0)
        try:
            with pytest.raises(req_lib.exceptions.Timeout):
                upload_task_item("temp_images/item_retry.jpg", "wikipedia", task_item, "jpg", self._oauth_obj())
            assert temp_file.exists()
        finally:
            upload_task_item.pop_request()

        upload_task_item.push_request(retries=upload_task_item.max_retries)
        try:
            with pytest.raises(req_lib.exceptions.Timeout):
                upload_task_item("temp_images/item_retry.jpg", "wikipedia", task_item, "jpg", self._oauth_obj())
            assert not temp_file.exists()
        finally:
            upload_task_item.pop_request()



